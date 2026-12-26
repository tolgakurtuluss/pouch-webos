// testserver: a small SFTP server for Pouch's network tests (not packed in the .ipk).
// Usage: testserver -addr 127.0.0.1:2222 -user tv -pass secret -key /tmp/hostkey
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/pem"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"os"

	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:2222", "listen address")
	user := flag.String("user", "tv", "user name")
	pass := flag.String("pass", "secret", "password")
	keyFile := flag.String("key", "", "host key file (made when missing)")
	authKeys := flag.String("authorized", "", "file with one allowed public key (optional)")
	flag.Parse()

	signer := hostKey(*keyFile)
	cfg := &ssh.ServerConfig{
		PasswordCallback: func(c ssh.ConnMetadata, p []byte) (*ssh.Permissions, error) {
			if c.User() == *user && string(p) == *pass {
				return nil, nil
			}
			return nil, fmt.Errorf("denied")
		},
		PublicKeyCallback: func(c ssh.ConnMetadata, k ssh.PublicKey) (*ssh.Permissions, error) {
			if *authKeys == "" {
				return nil, fmt.Errorf("denied")
			}
			b, err := os.ReadFile(*authKeys)
			if err != nil {
				return nil, err
			}
			want, _, _, _, err := ssh.ParseAuthorizedKey(b)
			if err == nil && c.User() == *user && string(want.Marshal()) == string(k.Marshal()) {
				return nil, nil
			}
			return nil, fmt.Errorf("denied")
		},
	}
	cfg.AddHostKey(signer)
	ln, err := net.Listen("tcp", *addr)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("ready", ssh.FingerprintSHA256(signer.PublicKey()))
	for {
		c, err := ln.Accept()
		if err != nil {
			continue
		}
		go serve(c, cfg)
	}
}

func hostKey(file string) ssh.Signer {
	if b, err := os.ReadFile(file); err == nil {
		if s, err := ssh.ParsePrivateKey(b); err == nil {
			return s
		}
	}
	_, priv, _ := ed25519.GenerateKey(rand.Reader)
	blk, _ := ssh.MarshalPrivateKey(priv, "")
	if file != "" {
		os.WriteFile(file, pem.EncodeToMemory(blk), 0600)
	}
	s, _ := ssh.NewSignerFromKey(priv)
	return s
}

func serve(c net.Conn, cfg *ssh.ServerConfig) {
	_, chans, reqs, err := ssh.NewServerConn(c, cfg)
	if err != nil {
		c.Close()
		return
	}
	go ssh.DiscardRequests(reqs)
	for nc := range chans {
		if nc.ChannelType() != "session" {
			nc.Reject(ssh.UnknownChannelType, "no")
			continue
		}
		ch, in, err := nc.Accept()
		if err != nil {
			continue
		}
		go func() {
			for r := range in {
				ok := r.Type == "subsystem" && len(r.Payload) > 4 && string(r.Payload[4:]) == "sftp"
				r.Reply(ok, nil)
				if ok {
					s, err := sftp.NewServer(ch)
					if err == nil {
						if err := s.Serve(); err != nil && err != io.EOF {
							log.Print(err)
						}
					}
					ch.Close()
				}
			}
		}()
	}
}
