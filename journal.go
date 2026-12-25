package main

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	_ "github.com/lib/pq"
	"github.com/redis/go-redis/v9"
)

type Set struct {
	Name string
	Kg   float64
	Reps int
	Type string `json:",omitempty"`
}
type Workout struct {
	ID      string
	Title   string
	Date    time.Time
	Mood    int
	Seconds int
	Sets    []Set
}
type userRecord struct {
	Username string
	PassHash string
	Athlete  string
}
type store struct {
	db        *sql.DB
	cache     *redis.Client
	mu        sync.Mutex
	memory    map[string][]Workout
	users     map[string]userRecord
	templates map[string]json.RawMessage
}

func connect() *store {
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS workouts (
 athlete text NOT NULL, id text NOT NULL, finished timestamptz NOT NULL,
 data jsonb NOT NULL, PRIMARY KEY(athlete,id));
 CREATE INDEX IF NOT EXISTS history ON workouts(athlete,finished DESC);
 CREATE TABLE IF NOT EXISTS users (
 username text PRIMARY KEY, pass_hash text NOT NULL, athlete text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS templates (
 athlete text PRIMARY KEY, data jsonb NOT NULL DEFAULT '[]',
 updated_at timestamptz NOT NULL DEFAULT now())`)
	if err != nil {
		log.Fatal(err)
	}
	return &store{db: db, cache: redis.NewClient(&redis.Options{Addr: env("REDIS_ADDR", "redis:6379"), MaxRetries: -1, DialTimeout: time.Second})}
}

func (s *store) history(ctx context.Context, id string) ([]Workout, error) {
	if s.memory != nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		return append([]Workout{}, s.memory[id]...), nil
	}
	var list []Workout
	key := "history:" + id
	if b, err := s.cache.Get(ctx, key).Bytes(); err == nil && json.Unmarshal(b, &list) == nil {
		return list, nil
	}
	var b []byte
	err := s.db.QueryRowContext(ctx, `SELECT coalesce(json_agg(data ORDER BY finished DESC),'[]') FROM workouts WHERE athlete=$1`, id).Scan(&b)
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(b, &list); err == nil {
		s.cache.Set(ctx, key, b, 30*time.Second)
	}
	return list, err
}

func (s *store) save(ctx context.Context, id string, x Workout) error {
	if s.memory != nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		for _, old := range s.memory[id] {
			if old.ID == x.ID {
				return nil
			}
		}
		s.memory[id] = append([]Workout{x}, s.memory[id]...)
		return nil
	}
	b, _ := json.Marshal(x)
	_, err := s.db.ExecContext(ctx, `INSERT INTO workouts VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, id, x.ID, x.Date, string(b))
	if err == nil {
		s.cache.Del(ctx, "history:"+id)
	}
	return err
}

func (s *store) remove(ctx context.Context, athlete, workoutID string) error {
	if s.memory != nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		list := s.memory[athlete]
		out := list[:0]
		for _, w := range list {
			if w.ID != workoutID {
				out = append(out, w)
			}
		}
		s.memory[athlete] = out
		return nil
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM workouts WHERE athlete=$1 AND id=$2`, athlete, workoutID)
	if err == nil {
		s.cache.Del(ctx, "history:"+athlete)
	}
	return err
}

var (
	errUserExists = errors.New("user exists")
	errBadCreds   = errors.New("bad credentials")
	validUsername = regexp.MustCompile(`^[a-zA-Z0-9а-яА-ЯёЁ_-]{2,28}$`)
)

func hashPassword(password string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	dk, err := pbkdf2.Key(sha256.New, password, salt, 100000, 32)
	if err != nil {
		return "", err
	}
	return hex.EncodeToString(salt) + ":" + hex.EncodeToString(dk), nil
}

func verifyPassword(password, stored string) bool {
	parts := strings.SplitN(stored, ":", 2)
	if len(parts) != 2 {
		return false
	}
	salt, err1 := hex.DecodeString(parts[0])
	want, err2 := hex.DecodeString(parts[1])
	if err1 != nil || err2 != nil {
		return false
	}
	got, err := pbkdf2.Key(sha256.New, password, salt, 100000, len(want))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(got, want) == 1
}

func (s *store) registerUser(ctx context.Context, username, password string) (string, error) {
	hash, err := hashPassword(password)
	if err != nil {
		return "", err
	}
	athlete := hex.EncodeToString(randomID())
	if s.memory != nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.users == nil {
			s.users = make(map[string]userRecord)
		}
		if _, exists := s.users[username]; exists {
			return "", errUserExists
		}
		s.users[username] = userRecord{Username: username, PassHash: hash, Athlete: athlete}
		return athlete, nil
	}
	res, err := s.db.ExecContext(ctx, `INSERT INTO users(username, pass_hash, athlete) VALUES($1,$2,$3) ON CONFLICT (username) DO NOTHING`, username, hash, athlete)
	if err != nil {
		return "", err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return "", errUserExists
	}
	return athlete, nil
}

func (s *store) loginUser(ctx context.Context, username, password string) (string, error) {
	var rec userRecord
	if s.memory != nil {
		s.mu.Lock()
		r, ok := s.users[username]
		s.mu.Unlock()
		if !ok {
			return "", errBadCreds
		}
		rec = r
	} else {
		err := s.db.QueryRowContext(ctx, `SELECT username, pass_hash, athlete FROM users WHERE username=$1`, username).Scan(&rec.Username, &rec.PassHash, &rec.Athlete)
		if errors.Is(err, sql.ErrNoRows) {
			return "", errBadCreds
		}
		if err != nil {
			return "", err
		}
	}
	if !verifyPassword(password, rec.PassHash) {
		return "", errBadCreds
	}
	return rec.Athlete, nil
}

func (s *store) userByAthlete(ctx context.Context, athlete string) (string, error) {
	if len(athlete) != 64 {
		return "", nil
	}
	if s.memory != nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		for _, r := range s.users {
			if r.Athlete == athlete {
				return r.Username, nil
			}
		}
		return "", nil
	}
	var username string
	err := s.db.QueryRowContext(ctx, `SELECT username FROM users WHERE athlete=$1`, athlete).Scan(&username)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return username, err
}

func (s *store) getTemplates(ctx context.Context, athlete string) (json.RawMessage, error) {
	if s.memory != nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		if raw, ok := s.templates[athlete]; ok && len(raw) > 0 {
			return raw, nil
		}
		return json.RawMessage("[]"), nil
	}
	var b []byte
	err := s.db.QueryRowContext(ctx, `SELECT data FROM templates WHERE athlete=$1`, athlete).Scan(&b)
	if errors.Is(err, sql.ErrNoRows) {
		return json.RawMessage("[]"), nil
	}
	if err != nil {
		return nil, err
	}
	return json.RawMessage(b), nil
}

func (s *store) saveTemplates(ctx context.Context, athlete string, raw json.RawMessage) error {
	if s.memory != nil {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.templates == nil {
			s.templates = make(map[string]json.RawMessage)
		}
		s.templates[athlete] = append(json.RawMessage(nil), raw...)
		return nil
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO templates(athlete, data, updated_at) VALUES($1,$2,now()) ON CONFLICT(athlete) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`, athlete, string(raw))
	return err
}

func setAuthCookie(w http.ResponseWriter, athlete string) {
	http.SetCookie(w, &http.Cookie{
		Name:     "heavy",
		Value:    athlete,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Path:     "/",
		MaxAge:   31536000,
		Secure:   os.Getenv("SECURE_COOKIE") == "true",
	})
}

func valid(x Workout) bool {
	if len([]rune(x.Title)) > 80 {
		return false
	}
	if len(x.ID) < 8 || len(x.ID) > 64 || x.Mood < 1 || x.Mood > 5 || x.Seconds < 0 || x.Seconds > 86400 || len(x.Sets) < 1 || len(x.Sets) > 150 {
		return false
	}
	for _, v := range x.Sets {
		switch v.Type {
		case "", "normal", "warmup", "failure", "drop":
		default:
			return false
		}
		if len(v.Name) == 0 || len(v.Name) > 160 || v.Kg < 0 || v.Kg > 1000 || v.Reps < 1 || v.Reps > 500 {
			return false
		}
	}
	return true
}

func journalServer(s *store) http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /api/journal", func(w http.ResponseWriter, r *http.Request) {
		items, err := s.history(r.Context(), r.Header.Get("X-Athlete"))
		if err != nil {
			http.Error(w, "history unavailable", 503)
			return
		}
		send(w, items)
	})
	m.HandleFunc("POST /api/journal", func(w http.ResponseWriter, r *http.Request) {
		var x Workout
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536)).Decode(&x) != nil || !valid(x) {
			http.Error(w, "invalid workout", 400)
			return
		}
		x.Date = time.Now().UTC()
		if s.save(r.Context(), r.Header.Get("X-Athlete"), x) != nil {
			http.Error(w, "save failed", 503)
			return
		}
		w.WriteHeader(204)
	})
	m.HandleFunc("DELETE /api/journal", func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("id")
		if len(id) < 8 || len(id) > 64 {
			http.Error(w, "invalid id", 400)
			return
		}
		if s.remove(r.Context(), r.Header.Get("X-Athlete"), id) != nil {
			http.Error(w, "delete failed", 503)
			return
		}
		w.WriteHeader(204)
	})
	m.HandleFunc("GET /api/templates", func(w http.ResponseWriter, r *http.Request) {
		raw, err := s.getTemplates(r.Context(), r.Header.Get("X-Athlete"))
		if err != nil {
			http.Error(w, "templates unavailable", 503)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(raw)
	})
	m.HandleFunc("POST /api/templates", func(w http.ResponseWriter, r *http.Request) {
		var list []json.RawMessage
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536)).Decode(&list) != nil || len(list) > 100 {
			http.Error(w, "invalid templates", 400)
			return
		}
		raw, _ := json.Marshal(list)
		if s.saveTemplates(r.Context(), r.Header.Get("X-Athlete"), raw) != nil {
			http.Error(w, "save failed", 503)
			return
		}
		w.WriteHeader(204)
	})
	m.HandleFunc("GET /api/auth/me", func(w http.ResponseWriter, r *http.Request) {
		username, err := s.userByAthlete(r.Context(), r.Header.Get("X-Athlete"))
		if err != nil {
			http.Error(w, "auth unavailable", 503)
			return
		}
		send(w, map[string]any{"authenticated": username != "", "username": username})
	})
	m.HandleFunc("POST /api/auth/register", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Username, Password string }
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in) != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		u := strings.ToLower(strings.TrimSpace(in.Username))
		if !validUsername.MatchString(u) || len(in.Password) < 4 || len(in.Password) > 128 {
			http.Error(w, "Логин: 2–28 символов (буквы, цифры, _ или -), пароль: от 4 символов", 400)
			return
		}
		athlete, err := s.registerUser(r.Context(), u, in.Password)
		if errors.Is(err, errUserExists) {
			http.Error(w, "Такой логин уже занят", 409)
			return
		}
		if err != nil {
			http.Error(w, "register failed", 503)
			return
		}
		setAuthCookie(w, athlete)
		send(w, map[string]any{"authenticated": true, "username": u})
	})
	m.HandleFunc("POST /api/auth/login", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Username, Password string }
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in) != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		u := strings.ToLower(strings.TrimSpace(in.Username))
		athlete, err := s.loginUser(r.Context(), u, in.Password)
		if errors.Is(err, errBadCreds) {
			http.Error(w, "Неверный логин или пароль", 401)
			return
		}
		if err != nil {
			http.Error(w, "login failed", 503)
			return
		}
		setAuthCookie(w, athlete)
		send(w, map[string]any{"authenticated": true, "username": u})
	})
	m.HandleFunc("POST /api/auth/logout", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{
			Name:     "heavy",
			Value:    "",
			HttpOnly: true,
			SameSite: http.SameSiteLaxMode,
			Path:     "/",
			MaxAge:   -1,
			Secure:   os.Getenv("SECURE_COOKIE") == "true",
		})
		w.WriteHeader(204)
	})
	return m
}
