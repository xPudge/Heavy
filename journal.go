package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"os"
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
type store struct {
	db     *sql.DB
	cache  *redis.Client
	mu     sync.Mutex
	memory map[string][]Workout
}

func connect() *store {
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS workouts (
 athlete text NOT NULL, id text NOT NULL, finished timestamptz NOT NULL,
 data jsonb NOT NULL, PRIMARY KEY(athlete,id));
 CREATE INDEX IF NOT EXISTS history ON workouts(athlete,finished DESC)`)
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
	return m
}
