package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"time"
)

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func send(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

func proxy(addr string) http.Handler {
	u, err := url.Parse(addr)
	if err != nil {
		log.Fatal(err)
	}
	p := httputil.NewSingleHostReverseProxy(u)
	p.FlushInterval = -1
	return p
}

func gateway(journal, coach http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.Dir("web")))
	mux.Handle("/api/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == "POST" && r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "JSON required", 415)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/auth") {
			if c, err := r.Cookie("heavy"); err == nil && len(c.Value) == 64 {
				r.Header.Set("X-Athlete", c.Value)
			} else {
				r.Header.Del("X-Athlete")
			}
			r.Header.Del("Cookie")
			journal.ServeHTTP(w, r)
			return
		}
		c, err := r.Cookie("heavy")
		if err != nil || len(c.Value) != 64 {
			c = &http.Cookie{Name: "heavy", Value: hex.EncodeToString(randomID()), HttpOnly: true, SameSite: http.SameSiteLaxMode, Path: "/", MaxAge: 31536000, Secure: os.Getenv("SECURE_COOKIE") == "true"}
			http.SetCookie(w, c)
		}
		r.Header.Set("X-Athlete", c.Value)
		r.Header.Del("Cookie")
		if strings.HasPrefix(r.URL.Path, "/api/journal") || strings.HasPrefix(r.URL.Path, "/api/templates") {
			journal.ServeHTTP(w, r)
		} else {
			coach.ServeHTTP(w, r)
		}
	}))
	return http.NewCrossOriginProtection().Handler(mux)
}

func randomID() []byte {
	b := make([]byte, 32)
	rand.Read(b)
	return b
}

func main() {
	var h http.Handler
	switch os.Getenv("SERVICE") {
	case "gateway":
		h = gateway(proxy(env("JOURNAL_URL", "http://journal:8080")), proxy(env("COACH_URL", "http://coach:8080")))
	case "journal":
		h = journalServer(connect())
	case "coach":
		h = coachServer(remoteHistory)
	case "demo":
		s := &store{memory: make(map[string][]Workout)}
		h = gateway(journalServer(s), coachServer(s.history))
	default:
		log.Fatal("Set SERVICE=gateway, journal, coach or demo")
	}
	addr := env("ADDR", ":8080")
	log.Println(os.Getenv("SERVICE"), addr)
	server := http.Server{Addr: addr, Handler: h, ReadTimeout: 10 * time.Second, WriteTimeout: 65 * time.Second, IdleTimeout: 90 * time.Second}
	log.Fatal(server.ListenAndServe())
}
