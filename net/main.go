// pouchnet: SMB and SFTP access for Pouch, the webOS file manager.
//
// The Pouch service starts this program and talks to it with one JSON object per line: requests on stdin,
// answers and progress on stdout. It also serves remote files on 127.0.0.1 with byte ranges, for the TV's
// players, behind a token that only the service knows. It exits when stdin closes.
package main

import (
	"bufio"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"runtime/debug"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	smb2 "github.com/hirochachacha/go-smb2"
	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"
)

const version = "1.0.0"

// Conn is one saved or temporary server, as the service sends it.
type Conn struct {
	ID      string `json:"id"`
	Type    string `json:"type"` // smb or sftp
	Host    string `json:"host"`
	Port    int    `json:"port,omitempty"`
	User    string `json:"user,omitempty"`
	Pass    string `json:"pass,omitempty"`
	Domain  string `json:"domain,omitempty"`
	HostKey string `json:"hostKey,omitempty"` // SFTP: SHA256 fingerprint seen before; empty = trust on first use
	KeyFile string `json:"keyFile,omitempty"` // SFTP: private key that Pouch made for itself
}

type request struct {
	ID        int64  `json:"id"`
	Op        string `json:"op"`
	C         string `json:"c,omitempty"`
	Conn      *Conn  `json:"conn,omitempty"`
	Conns     []Conn `json:"conns,omitempty"`
	Path      string `json:"path,omitempty"`
	To        string `json:"to,omitempty"`
	Src       string `json:"src,omitempty"`
	Dest      string `json:"dest,omitempty"`
	Max       int64  `json:"max,omitempty"`
	Target    int64  `json:"target,omitempty"`
	KeyFile   string `json:"keyFile,omitempty"`
	Overwrite bool   `json:"overwrite,omitempty"`
}

type entry struct {
	Name  string `json:"name"`
	Dir   bool   `json:"dir,omitempty"`
	Size  int64  `json:"size"`
	Mtime int64  `json:"mtime"`
	Link  bool   `json:"link,omitempty"`
}

// ---------- output ----------

var outMu sync.Mutex
var out = json.NewEncoder(os.Stdout)

func send(v map[string]interface{}) {
	outMu.Lock()
	defer outMu.Unlock()
	_ = out.Encode(v)
}

func reply(id int64, v map[string]interface{}) {
	if v == nil {
		v = map[string]interface{}{}
	}
	v["id"] = id
	v["ok"] = true
	send(v)
}

func replyErr(id int64, err error) {
	send(map[string]interface{}{"id": id, "ok": false, "code": codeOf(err), "error": err.Error()})
}

type codedError struct {
	code string
	msg  string
}

func (e *codedError) Error() string { return e.msg }

func coded(code, msg string) error { return &codedError{code, msg} }

// codeOf turns an error into one of the codes the Pouch app knows.
func codeOf(err error) string {
	var ce *codedError
	if errors.As(err, &ce) {
		return ce.code
	}
	if errors.Is(err, context.Canceled) {
		return "CANCELLED"
	}
	if errors.Is(err, os.ErrNotExist) {
		return "ENOENT"
	}
	if errors.Is(err, os.ErrExist) {
		return "EEXIST"
	}
	if errors.Is(err, os.ErrPermission) {
		return "EACCES"
	}
	var re *smb2.ResponseError
	if errors.As(err, &re) {
		switch re.Code {
		case 0xC000006D, 0xC000006E, 0xC0000070, 0xC0000071, 0xC0000072, 0xC0000193, 0xC0000224, 0xC0000234, 0xC000015B:
			return "NET_AUTH"
		case 0xC00000CC:
			return "ENOENT"
		case 0xC0000022:
			return "EACCES"
		case 0xC0000101:
			return "ENOTEMPTY"
		}
	}
	var se *sftp.StatusError
	if errors.As(err, &se) {
		switch se.FxCode() {
		case sftp.ErrSSHFxNoSuchFile:
			return "ENOENT"
		case sftp.ErrSSHFxPermissionDenied:
			return "EACCES"
		}
	}
	var ne net.Error
	if errors.As(err, &ne) {
		return "NET_UNREACHABLE"
	}
	if strings.Contains(err.Error(), "unable to authenticate") || strings.Contains(err.Error(), "no supported methods remain") {
		return "NET_AUTH"
	}
	return "NET_ERROR"
}

// ---------- connections ----------

type session struct {
	conn  Conn
	mu    sync.Mutex
	smb   *smb2.Session
	tcp   net.Conn
	share map[string]*smb2.Share
	ssh   *ssh.Client
	sftp  *sftp.Client
	seen  string // SFTP host key fingerprint of this connection
}

var (
	connsMu  sync.Mutex
	conns    = map[string]Conn{}
	sessions = map[string]*session{}
)

func sameConn(a, b Conn) bool {
	return a.Type == b.Type && a.Host == b.Host && a.Port == b.Port && a.User == b.User && a.Pass == b.Pass &&
		a.Domain == b.Domain && a.HostKey == b.HostKey && a.KeyFile == b.KeyFile
}

func (s *session) close() {
	if s.sftp != nil {
		s.sftp.Close()
	}
	if s.ssh != nil {
		s.ssh.Close()
	}
	for _, sh := range s.share {
		sh.Umount()
	}
	if s.smb != nil {
		s.smb.Logoff()
	}
	if s.tcp != nil {
		s.tcp.Close()
	}
	s.smb, s.tcp, s.ssh, s.sftp = nil, nil, nil, nil
	s.share = map[string]*smb2.Share{}
}

func getSession(id string, inline *Conn) (*session, error) {
	connsMu.Lock()
	defer connsMu.Unlock()
	c, ok := conns[id]
	if inline != nil {
		c, ok = *inline, true
		if c.ID == "" {
			c.ID = "tmp"
		}
		id = c.ID
	}
	if !ok {
		return nil, coded("NET_UNKNOWN", "unknown server "+id)
	}
	s := sessions[id]
	if s != nil && !sameConn(s.conn, c) {
		s.close()
		s = nil
	}
	if s == nil {
		s = &session{conn: c, share: map[string]*smb2.Share{}}
		sessions[id] = s
	}
	return s, nil
}

func dropSession(s *session) {
	s.mu.Lock()
	s.close()
	s.mu.Unlock()
}

func hostPort(c Conn, def int) string {
	p := c.Port
	if p == 0 {
		p = def
	}
	return net.JoinHostPort(c.Host, strconv.Itoa(p))
}

func dialTCP(ctx context.Context, addr string) (net.Conn, error) {
	d := net.Dialer{Timeout: 8 * time.Second, KeepAlive: 30 * time.Second}
	c, err := d.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, coded("NET_UNREACHABLE", "cannot reach "+addr+": "+err.Error())
	}
	return c, nil
}

// smbConnect logs in. With no user name it tries the guest account, then an anonymous login.
func (s *session) smbConnect(ctx context.Context) error {
	if s.smb != nil {
		return nil
	}
	tries := []smb2.NTLMInitiator{{User: s.conn.User, Password: s.conn.Pass, Domain: s.conn.Domain}}
	if s.conn.User == "" {
		tries = []smb2.NTLMInitiator{{User: "Guest"}, {User: ""}}
	}
	var last error
	for i := range tries {
		tcp, err := dialTCP(ctx, hostPort(s.conn, 445))
		if err != nil {
			return err
		}
		d := &smb2.Dialer{Initiator: &tries[i]}
		sess, err := d.DialContext(ctx, tcp)
		if err == nil {
			s.smb, s.tcp = sess, tcp
			return nil
		}
		tcp.Close()
		last = err
	}
	if codeOf(last) == "EACCES" || codeOf(last) == "NET_ERROR" {
		return coded("NET_AUTH", "login refused: "+last.Error())
	}
	return last
}

func (s *session) sftpConnect(ctx context.Context) error {
	if s.sftp != nil {
		return nil
	}
	auth := []ssh.AuthMethod{}
	if s.conn.KeyFile != "" {
		if signer, err := loadKey(s.conn.KeyFile); err == nil {
			auth = append(auth, ssh.PublicKeys(signer))
		}
	}
	if s.conn.Pass != "" {
		pass := s.conn.Pass
		auth = append(auth, ssh.Password(pass), ssh.KeyboardInteractive(func(user, instr string, qs []string, echos []bool) ([]string, error) {
			ans := make([]string, len(qs))
			for i := range qs {
				ans[i] = pass
			}
			return ans, nil
		}))
	}
	want := s.conn.HostKey
	cfg := &ssh.ClientConfig{
		User:    s.conn.User,
		Auth:    auth,
		Timeout: 10 * time.Second,
		HostKeyCallback: func(host string, remote net.Addr, key ssh.PublicKey) error {
			fp := ssh.FingerprintSHA256(key)
			s.seen = fp
			if want != "" && want != fp {
				return coded("NET_HOSTKEY", "the server's key changed: "+fp)
			}
			return nil
		},
	}
	tcp, err := dialTCP(ctx, hostPort(s.conn, 22))
	if err != nil {
		return err
	}
	cc, chans, reqs, err := ssh.NewClientConn(tcp, hostPort(s.conn, 22), cfg)
	if err != nil {
		tcp.Close()
		var ce *codedError
		if errors.As(err, &ce) {
			return ce
		}
		if strings.Contains(err.Error(), "unable to authenticate") {
			return coded("NET_AUTH", "login refused")
		}
		return coded("NET_UNREACHABLE", err.Error())
	}
	client := ssh.NewClient(cc, chans, reqs)
	sc, err := sftp.NewClient(client, sftp.MaxPacket(32768), sftp.UseConcurrentReads(true))
	if err != nil {
		client.Close()
		return coded("NET_ERROR", "the server has no SFTP: "+err.Error())
	}
	s.ssh, s.sftp = client, sc
	return nil
}

// fsys is what every operation needs from a server, whatever its type.
type fsys interface {
	ReadDir(p string) ([]os.FileInfo, error)
	Stat(p string) (os.FileInfo, error)
	Open(p string) (rfile, error)
	Create(p string) (io.WriteCloser, error)
	Mkdir(p string) error
	Rename(a, b string) error
	Remove(p string) error
}

type rfile interface {
	io.ReadSeeker
	io.Closer
	Stat() (os.FileInfo, error)
}

type smbFS struct{ sh *smb2.Share }

func (f smbFS) ReadDir(p string) ([]os.FileInfo, error) { return f.sh.ReadDir(p) }
func (f smbFS) Stat(p string) (os.FileInfo, error)      { return f.sh.Stat(p) }
func (f smbFS) Open(p string) (rfile, error)            { return f.sh.Open(p) }
func (f smbFS) Create(p string) (io.WriteCloser, error) {
	return f.sh.OpenFile(p, os.O_RDWR|os.O_CREATE|os.O_EXCL, 0644)
}
func (f smbFS) Mkdir(p string) error     { return f.sh.Mkdir(p, 0755) }
func (f smbFS) Rename(a, b string) error { return f.sh.Rename(a, b) }
func (f smbFS) Remove(p string) error    { return f.sh.Remove(p) }

type sftpFS struct{ c *sftp.Client }

func (f sftpFS) ReadDir(p string) ([]os.FileInfo, error) { return f.c.ReadDir(p) }
func (f sftpFS) Stat(p string) (os.FileInfo, error)      { return f.c.Stat(p) }
func (f sftpFS) Open(p string) (rfile, error)            { return f.c.Open(p) }
func (f sftpFS) Create(p string) (io.WriteCloser, error) {
	return f.c.OpenFile(p, os.O_RDWR|os.O_CREATE|os.O_EXCL)
}
func (f sftpFS) Mkdir(p string) error     { return f.c.Mkdir(p) }
func (f sftpFS) Rename(a, b string) error { return f.c.Rename(a, b) }
func (f sftpFS) Remove(p string) error {
	st, err := f.c.Lstat(p)
	if err == nil && st.IsDir() {
		return f.c.RemoveDirectory(p)
	}
	return f.c.Remove(p)
}

// resolve gives the file system and the path inside it. SMB paths start with the share name ("Movies/a.mkv");
// the empty path is the list of shares. SFTP paths are the server's own ("/home/me/a.mkv"); empty is the home folder.
func resolve(ctx context.Context, s *session, p string) (fsys, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn.Type == "sftp" {
		if err := s.sftpConnect(ctx); err != nil {
			return nil, "", err
		}
		if p == "" {
			wd, err := s.sftp.Getwd()
			if err != nil {
				wd = "/"
			}
			p = wd
		}
		return sftpFS{s.sftp}, path.Clean("/" + strings.TrimPrefix(p, "/")), nil
	}
	if err := s.smbConnect(ctx); err != nil {
		return nil, "", err
	}
	p = strings.Trim(path.Clean("/"+p), "/")
	if p == "" {
		return nil, "", nil
	}
	parts := strings.SplitN(p, "/", 2)
	sh := s.share[parts[0]]
	if sh == nil {
		var err error
		sh, err = s.smb.Mount(parts[0])
		if err != nil {
			return nil, "", err
		}
		s.share[parts[0]] = sh
	}
	inner := ""
	if len(parts) == 2 {
		inner = strings.ReplaceAll(parts[1], "/", `\`)
	}
	return smbFS{sh.WithContext(ctx)}, inner, nil
}

// join builds a child path inside the server's own path style.
func join(s *session, dir, name string) string {
	if s.conn.Type == "smb" {
		if dir == "" {
			return name
		}
		return dir + `\` + name
	}
	return path.Join(dir, name)
}

// withRetry runs fn once more after a fresh login when the connection broke.
func withRetry(ctx context.Context, s *session, fn func() error) error {
	err := fn()
	if err == nil || ctx.Err() != nil {
		return err
	}
	switch codeOf(err) {
	case "ENOENT", "EEXIST", "EACCES", "NET_AUTH", "NET_HOSTKEY", "ENOTEMPTY", "CANCELLED":
		return err
	}
	dropSession(s)
	return fn()
}

func toEntry(fi os.FileInfo) entry {
	return entry{Name: fi.Name(), Dir: fi.IsDir(), Size: fi.Size(), Mtime: fi.ModTime().UnixNano() / 1e6, Link: fi.Mode()&os.ModeSymlink != 0}
}

// ---------- operations ----------

type job struct {
	cancel context.CancelFunc
}

var (
	jobsMu sync.Mutex
	jobs   = map[int64]*job{}
)

func handle(r request) {
	ctx, cancel := context.WithCancel(context.Background())
	jobsMu.Lock()
	jobs[r.ID] = &job{cancel}
	jobsMu.Unlock()
	defer func() {
		cancel()
		jobsMu.Lock()
		delete(jobs, r.ID)
		jobsMu.Unlock()
		if p := recover(); p != nil {
			replyErr(r.ID, fmt.Errorf("internal error: %v", p))
		}
	}()
	res, err := run(ctx, r)
	if err != nil {
		replyErr(r.ID, err)
		return
	}
	reply(r.ID, res)
}

func run(ctx context.Context, r request) (map[string]interface{}, error) {
	switch r.Op {
	case "conns":
		connsMu.Lock()
		next := map[string]Conn{}
		for _, c := range r.Conns {
			next[c.ID] = c
		}
		for id, s := range sessions {
			if c, ok := next[id]; !ok || !sameConn(c, s.conn) {
				s.close()
				delete(sessions, id)
			}
		}
		conns = next
		connsMu.Unlock()
		return nil, nil
	case "cancel":
		jobsMu.Lock()
		if j := jobs[r.Target]; j != nil {
			j.cancel()
		}
		jobsMu.Unlock()
		return nil, nil
	case "scan":
		return map[string]interface{}{"hosts": scan(ctx)}, nil
	case "pubkey":
		line, err := pubkey(r.KeyFile)
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{"pubkey": line}, nil
	}

	s, err := getSession(r.C, r.Conn)
	if err != nil {
		return nil, err
	}
	switch r.Op {
	case "test":
		var res map[string]interface{}
		err := withRetry(ctx, s, func() error {
			fs, p, err := resolve(ctx, s, "")
			if err != nil {
				return err
			}
			res = map[string]interface{}{}
			if s.conn.Type == "sftp" {
				res["hostKey"] = s.seen
				res["home"] = p
				_ = fs
			} else {
				names, err := s.smb.ListSharenames()
				if err == nil {
					res["shares"] = visibleShares(names)
				}
			}
			return nil
		})
		if r.Conn != nil {
			dropSession(s)
			connsMu.Lock()
			if sessions["tmp"] == s {
				delete(sessions, "tmp")
			}
			connsMu.Unlock()
		}
		return res, err
	case "list":
		var list []entry
		var where string
		err := withRetry(ctx, s, func() error {
			fs, p, err := resolve(ctx, s, r.Path)
			if err != nil {
				return err
			}
			list = []entry{}
			if fs == nil {
				names, err := s.smb.ListSharenames()
				if err != nil {
					return err
				}
				for _, n := range visibleShares(names) {
					list = append(list, entry{Name: n, Dir: true})
				}
				return nil
			}
			where = p
			fis, err := fs.ReadDir(p)
			if err != nil {
				return err
			}
			for _, fi := range fis {
				if fi.Name() == "." || fi.Name() == ".." {
					continue
				}
				e := toEntry(fi)
				if e.Link && s.conn.Type == "sftp" {
					if st, err := fs.Stat(path.Join(p, fi.Name())); err == nil {
						e.Dir, e.Size = st.IsDir(), st.Size()
					}
				}
				list = append(list, e)
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
		res := map[string]interface{}{"entries": list}
		if s.conn.Type == "sftp" {
			res["path"] = where
		}
		return res, nil
	case "stat":
		var e entry
		err := withRetry(ctx, s, func() error {
			fs, p, err := resolve(ctx, s, r.Path)
			if err != nil {
				return err
			}
			if fs == nil {
				e = entry{Name: "", Dir: true}
				return nil
			}
			fi, err := fs.Stat(p)
			if err != nil {
				return err
			}
			e = toEntry(fi)
			return nil
		})
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{"entry": e}, nil
	case "size":
		var total, files, dirs int64
		err := withRetry(ctx, s, func() error {
			total, files, dirs = 0, 0, 0
			fs, p, err := resolve(ctx, s, r.Path)
			if err != nil {
				return err
			}
			if fs == nil {
				return coded("EINVAL", "pick a shared folder first")
			}
			return walk(ctx, s, fs, p, func(fi os.FileInfo) {
				if fi.IsDir() {
					dirs++
				} else {
					files++
					total += fi.Size()
				}
			})
		})
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{"size": total, "files": files, "dirs": dirs}, nil
	case "mkdir", "rename", "remove":
		err := withRetry(ctx, s, func() error {
			fs, p, err := resolve(ctx, s, r.Path)
			if err != nil {
				return err
			}
			if fs == nil || p == "" {
				return coded("EINVAL", "not inside a shared folder")
			}
			switch r.Op {
			case "mkdir":
				return fs.Mkdir(p)
			case "rename":
				_, to, err := resolve(ctx, s, r.To)
				if err != nil {
					return err
				}
				return fs.Rename(p, to)
			default:
				return removeAll(ctx, s, fs, p)
			}
		})
		return nil, err
	case "read":
		var data []byte
		err := withRetry(ctx, s, func() error {
			fs, p, err := resolve(ctx, s, r.Path)
			if err != nil {
				return err
			}
			if fs == nil {
				return coded("EINVAL", "not a file")
			}
			f, err := fs.Open(p)
			if err != nil {
				return err
			}
			defer f.Close()
			max := r.Max
			if max <= 0 || max > 8<<20 {
				max = 8 << 20
			}
			data, err = io.ReadAll(io.LimitReader(f, max))
			return err
		})
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{"data": base64.StdEncoding.EncodeToString(data)}, nil
	case "get":
		return transfer(ctx, r, s, true)
	case "put":
		return transfer(ctx, r, s, false)
	}
	return nil, coded("EINVAL", "unknown operation "+r.Op)
}

// visibleShares leaves out administrative shares such as IPC$ and C$.
func visibleShares(names []string) []string {
	out := []string{}
	for _, n := range names {
		if strings.HasSuffix(n, "$") {
			continue
		}
		out = append(out, n)
	}
	sort.Strings(out)
	return out
}

func walk(ctx context.Context, s *session, fs fsys, p string, fn func(os.FileInfo)) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	fi, err := fs.Stat(p)
	if err != nil {
		return err
	}
	fn(fi)
	if !fi.IsDir() {
		return nil
	}
	fis, err := fs.ReadDir(p)
	if err != nil {
		return err
	}
	for _, c := range fis {
		if c.Name() == "." || c.Name() == ".." {
			continue
		}
		if err := walk(ctx, s, fs, join(s, p, c.Name()), fn); err != nil {
			return err
		}
	}
	return nil
}

func removeAll(ctx context.Context, s *session, fs fsys, p string) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	fi, err := fs.Stat(p)
	if err != nil {
		return err
	}
	if fi.IsDir() && fi.Mode()&os.ModeSymlink == 0 {
		fis, err := fs.ReadDir(p)
		if err != nil {
			return err
		}
		for _, c := range fis {
			if c.Name() == "." || c.Name() == ".." {
				continue
			}
			if err := removeAll(ctx, s, fs, join(s, p, c.Name())); err != nil {
				return err
			}
		}
	}
	return fs.Remove(p)
}

// ---------- copying ----------

type progress struct {
	id    int64
	bytes int64
	files int64
	cur   string
	last  time.Time
}

func (p *progress) add(n int64, name string) {
	p.bytes += n
	if name != "" {
		p.cur = name
	}
	if time.Since(p.last) > 300*time.Millisecond {
		p.last = time.Now()
		send(map[string]interface{}{"id": p.id, "ev": "progress", "bytes": p.bytes, "files": p.files, "cur": p.cur})
	}
}

func copyStream(ctx context.Context, dst io.Writer, src io.Reader, pr *progress, name string) error {
	buf := make([]byte, 256*1024)
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		n, rerr := src.Read(buf)
		if n > 0 {
			if _, werr := dst.Write(buf[:n]); werr != nil {
				return werr
			}
			pr.add(int64(n), name)
		}
		if rerr == io.EOF {
			return nil
		}
		if rerr != nil {
			return rerr
		}
	}
}

// transfer copies a file or folder: get = server to TV (dest is a TV path that must not exist yet),
// put = TV to server (src is a TV path, path is the new item's server path).
func transfer(ctx context.Context, r request, s *session, get bool) (map[string]interface{}, error) {
	fs, p, err := resolve(ctx, s, r.Path)
	if err != nil {
		return nil, err
	}
	if fs == nil || p == "" {
		return nil, coded("EINVAL", "not inside a shared folder")
	}
	pr := &progress{id: r.ID}
	if get {
		if _, err := os.Lstat(r.Dest); err == nil {
			return nil, coded("EEXIST", r.Dest+" already exists")
		}
		err = getTree(ctx, s, fs, p, r.Dest, pr)
		if err != nil {
			os.RemoveAll(r.Dest)
		}
	} else {
		if _, err := fs.Stat(p); err == nil {
			if !r.Overwrite {
				return nil, coded("EEXIST", "already exists on the server")
			}
			if err := removeAll(ctx, s, fs, p); err != nil {
				return nil, err
			}
		}
		err = putTree(ctx, s, fs, r.Src, p, pr)
		if err != nil {
			removeAll(context.Background(), s, fs, p)
		}
	}
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{"bytes": pr.bytes, "files": pr.files}, nil
}

func getTree(ctx context.Context, s *session, fs fsys, p, dest string, pr *progress) error {
	fi, err := fs.Stat(p)
	if err != nil {
		return err
	}
	if fi.IsDir() {
		if err := os.Mkdir(dest, 0755); err != nil {
			return err
		}
		fis, err := fs.ReadDir(p)
		if err != nil {
			return err
		}
		for _, c := range fis {
			if c.Name() == "." || c.Name() == ".." || strings.ContainsAny(c.Name(), "/\x00") {
				continue
			}
			if err := getTree(ctx, s, fs, join(s, p, c.Name()), filepath.Join(dest, c.Name()), pr); err != nil {
				return err
			}
		}
		return nil
	}
	in, err := fs.Open(p)
	if err != nil {
		return err
	}
	defer in.Close()
	outF, err := os.OpenFile(dest, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if err != nil {
		return err
	}
	err = copyStream(ctx, outF, in, pr, fi.Name())
	if cerr := outF.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		os.Chtimes(dest, fi.ModTime(), fi.ModTime())
		pr.files++
	}
	return err
}

func putTree(ctx context.Context, s *session, fs fsys, src, p string, pr *progress) error {
	fi, err := os.Stat(src)
	if err != nil {
		return err
	}
	if fi.IsDir() {
		if err := fs.Mkdir(p); err != nil {
			return err
		}
		names, err := readNames(src)
		if err != nil {
			return err
		}
		for _, n := range names {
			if err := putTree(ctx, s, fs, filepath.Join(src, n), join(s, p, n), pr); err != nil {
				return err
			}
		}
		return nil
	}
	if !fi.Mode().IsRegular() {
		return nil
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	w, err := fs.Create(p)
	if err != nil {
		return err
	}
	err = copyStream(ctx, w, in, pr, fi.Name())
	if cerr := w.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		pr.files++
	}
	return err
}

func readNames(dir string) ([]string, error) {
	f, err := os.Open(dir)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	names, err := f.Readdirnames(-1)
	sort.Strings(names)
	return names, err
}

// ---------- file server for the players ----------

var token string

func serveHTTP() (string, error) {
	b := make([]byte, 16)
	rand.Read(b)
	token = fmt.Sprintf("%x", b)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/f", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Range")
		if req.Method == http.MethodOptions {
			return
		}
		q := req.URL.Query()
		if subtle.ConstantTimeCompare([]byte(q.Get("t")), []byte(token)) != 1 {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		s, err := getSession(q.Get("c"), nil)
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		ctx := req.Context()
		var f rfile
		err = withRetry(ctx, s, func() error {
			fs, p, err := resolve(ctx, s, q.Get("p"))
			if err != nil {
				return err
			}
			if fs == nil {
				return coded("EINVAL", "not a file")
			}
			f, err = fs.Open(p)
			return err
		})
		if err != nil {
			code := http.StatusBadGateway
			if codeOf(err) == "ENOENT" {
				code = http.StatusNotFound
			}
			http.Error(w, err.Error(), code)
			return
		}
		defer f.Close()
		fi, err := f.Stat()
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		http.ServeContent(w, req, path.Base(strings.ReplaceAll(q.Get("p"), `\`, "/")), fi.ModTime(), f)
	})
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)
	return fmt.Sprintf("http://127.0.0.1:%d/f?t=%s", ln.Addr().(*net.TCPAddr).Port, token), nil
}

// ---------- finding SMB servers on the home network ----------

type host struct {
	IP   string `json:"ip"`
	Name string `json:"name,omitempty"`
}

func scan(ctx context.Context) []host {
	var targets []net.IP
	seen := map[string]bool{}
	ifs, _ := net.Interfaces()
	for _, ifc := range ifs {
		if ifc.Flags&net.FlagUp == 0 || ifc.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := ifc.Addrs()
		for _, a := range addrs {
			ipn, ok := a.(*net.IPNet)
			if !ok {
				continue
			}
			ip4 := ipn.IP.To4()
			if ip4 == nil || !ip4.IsPrivate() {
				continue
			}
			base := fmt.Sprintf("%d.%d.%d.", ip4[0], ip4[1], ip4[2])
			if seen[base] {
				continue
			}
			seen[base] = true
			for i := 1; i < 255; i++ {
				ip := net.ParseIP(base + strconv.Itoa(i)).To4()
				if !ip.Equal(ip4) {
					targets = append(targets, ip)
				}
			}
		}
	}
	var mu sync.Mutex
	found := []host{}
	sem := make(chan struct{}, 48)
	var wg sync.WaitGroup
	for _, ip := range targets {
		if ctx.Err() != nil {
			break
		}
		wg.Add(1)
		sem <- struct{}{}
		go func(ip net.IP) {
			defer wg.Done()
			defer func() { <-sem }()
			c, err := net.DialTimeout("tcp", net.JoinHostPort(ip.String(), "445"), 400*time.Millisecond)
			if err != nil {
				return
			}
			c.Close()
			h := host{IP: ip.String(), Name: netbiosName(ip)}
			if h.Name == "" {
				rctx, cancel := context.WithTimeout(ctx, 600*time.Millisecond)
				names, _ := net.DefaultResolver.LookupAddr(rctx, ip.String())
				cancel()
				if len(names) > 0 {
					h.Name = strings.TrimSuffix(strings.SplitN(names[0], ".", 2)[0], ".")
				}
			}
			mu.Lock()
			found = append(found, h)
			mu.Unlock()
		}(ip)
	}
	wg.Wait()
	sort.Slice(found, func(i, j int) bool {
		a, b := net.ParseIP(found[i].IP).To4(), net.ParseIP(found[j].IP).To4()
		return binary.BigEndian.Uint32(a) < binary.BigEndian.Uint32(b)
	})
	return found
}

// netbiosName asks a Windows or Samba computer for its name (NetBIOS node status, UDP 137).
func netbiosName(ip net.IP) string {
	c, err := net.DialTimeout("udp", net.JoinHostPort(ip.String(), "137"), 300*time.Millisecond)
	if err != nil {
		return ""
	}
	defer c.Close()
	q := []byte{0x50, 0x4f, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0x20, 'C', 'K'}
	for i := 0; i < 30; i++ {
		q = append(q, 'A')
	}
	q = append(q, 0, 0, 0x21, 0, 1)
	c.SetDeadline(time.Now().Add(700 * time.Millisecond))
	if _, err := c.Write(q); err != nil {
		return ""
	}
	b := make([]byte, 1024)
	n, err := c.Read(b)
	if err != nil || n < 57 {
		return ""
	}
	count := int(b[56])
	for i := 0; i < count && 57+i*18+18 <= n; i++ {
		rec := b[57+i*18 : 57+i*18+18]
		flags := binary.BigEndian.Uint16(rec[16:18])
		if rec[15] == 0x00 && flags&0x8000 == 0 { // workstation name, not a group
			return strings.TrimSpace(string(rec[:15]))
		}
	}
	return ""
}

// ---------- Pouch's own SSH key ----------

func loadKey(file string) (ssh.Signer, error) {
	b, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	return ssh.ParsePrivateKey(b)
}

func pubkey(file string) (string, error) {
	if file == "" {
		return "", coded("EINVAL", "no key file")
	}
	signer, err := loadKey(file)
	if err != nil {
		_, priv, gerr := ed25519.GenerateKey(rand.Reader)
		if gerr != nil {
			return "", gerr
		}
		blk, merr := ssh.MarshalPrivateKey(priv, "pouch@webos")
		if merr != nil {
			return "", merr
		}
		if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
			return "", err
		}
		if err := os.WriteFile(file, pem.EncodeToMemory(blk), 0600); err != nil {
			return "", err
		}
		signer, err = loadKey(file)
		if err != nil {
			return "", err
		}
	}
	return strings.TrimSpace(string(ssh.MarshalAuthorizedKey(signer.PublicKey()))) + " pouch@webos", nil
}

// ---------- main ----------

func main() {
	if len(os.Args) > 1 && os.Args[1] == "version" {
		fmt.Println("pouchnet " + version)
		return
	}
	// Gentle on a TV: collect garbage early and keep the heap small.
	debug.SetGCPercent(50)
	debug.SetMemoryLimit(48 << 20)
	url, err := serveHTTP()
	if err != nil {
		send(map[string]interface{}{"id": 0, "ok": false, "error": err.Error()})
		os.Exit(1)
	}
	send(map[string]interface{}{"id": 0, "ok": true, "ev": "hello", "version": version, "http": url})
	sc := bufio.NewScanner(os.Stdin)
	sc.Buffer(make([]byte, 64*1024), 4<<20)
	var wg sync.WaitGroup
	for sc.Scan() {
		var r request
		if err := json.Unmarshal(sc.Bytes(), &r); err != nil {
			continue
		}
		if r.Op == "conns" || r.Op == "cancel" {
			handle(r)
			continue
		}
		wg.Add(1)
		go func() { defer wg.Done(); handle(r) }()
	}
	// The service went away: stop the transfers that are still running and leave.
	jobsMu.Lock()
	for _, j := range jobs {
		j.cancel()
	}
	jobsMu.Unlock()
	wg.Wait()
	os.Exit(0)
}
