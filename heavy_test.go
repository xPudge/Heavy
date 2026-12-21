package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
)

func TestCycle(t *testing.T) {
	now := time.Date(2026, 12, 21, 12, 0, 0, 0, time.UTC)
	exercise := "Мой жим"
	items := []Workout{{Date: now, Sets: []Set{{exercise, 50, 9, ""}, {exercise, 55, 1, "warmup"}}}, {Date: now}, {Date: now}}
	p := recommend(items, 4, now)
	if p.Light || len(p.Suggestions) != 1 || p.Suggestions[exercise].Reps != 10 || p.Suggestions[exercise].Kg != 50 {
		t.Fatal(p)
	}
	p = recommend(items, 5, now.AddDate(0, 0, 21))
	if !p.Light || p.Week != 4 || p.Suggestions[exercise].Kg != 40 || p.Count != 2 {
		t.Fatal(p)
	}
	if recommend(items, 3, now.AddDate(0, 0, 28)).Light {
		t.Fatal("cycle did not reset")
	}
	items[2].Sets = []Set{{exercise, 50, 11, "normal"}}
	if !recommend(items, 5, now).Light || !recommend(items, 1, now).Rest {
		t.Fatal("missing recovery")
	}
}

func TestAI(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if !strings.Contains(string(body), "recent") || r.Header.Get("Authorization") != "Bearer test" {
			t.Error("missing context or authorization")
		}
		fmt.Fprint(w, `data: {"choices":[{"delta":{"content":"{\"load\":\"light\",\"reason\":\"test\"}"}}]}`+"\n\ndata: [DONE]\n\n")
	}))
	defer provider.Close()
	t.Setenv("OPENCODE_API_KEY", "test")
	t.Setenv("AI_URL", provider.URL)
	h := coachServer(func(context.Context, string) ([]Workout, error) { return []Workout{}, nil })
	for _, tc := range []struct {
		path   string
		status int
		text   string
	}{
		{"plan?mood=3", 200, `"Count":2`},
		{"plan?mood=1", 502, "unavailable"},
		{"chat?mood=3", 200, `"done":"ok"`},
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("POST", "/api/"+tc.path, strings.NewReader(`{"Question":"test"}`)))
		if w.Code != tc.status || !strings.Contains(w.Body.String(), tc.text) {
			t.Fatal(tc, w.Code, w.Body.String())
		}
	}
}

func TestServices(t *testing.T) {
	storage := &store{memory: make(map[string][]Workout)}
	var cache *miniredis.Miniredis
	if db := os.Getenv("TEST_DATABASE_URL"); db != "" {
		cache = miniredis.RunT(t)
		t.Setenv("DATABASE_URL", db)
		t.Setenv("REDIS_ADDR", cache.Addr())
		storage = connect()
		defer storage.db.Close()
		defer storage.cache.Close()
	}
	journal := httptest.NewServer(journalServer(storage))
	defer journal.Close()
	t.Setenv("JOURNAL_URL", journal.URL)
	t.Setenv("SECURE_COOKIE", "false")
	coach := httptest.NewServer(coachServer(remoteHistory))
	defer coach.Close()
	api := httptest.NewServer(gateway(proxy(journal.URL), proxy(coach.URL)))
	defer api.Close()
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar}
	get := func(path string) string {
		res, err := client.Get(api.URL + "/api/" + path)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		if res.StatusCode != 200 {
			t.Fatal(string(b))
		}
		return strings.TrimSpace(string(b))
	}
	if get("journal") != "[]" {
		t.Fatal("expected empty journal")
	}
	if cache != nil && len(cache.Keys()) != 1 {
		t.Fatal("cache miss")
	}
	for range 2 {
		res, err := client.Post(api.URL+"/api/journal", "application/json", strings.NewReader(`{"ID":"session1","Title":"Вечер","Mood":3,"Sets":[{"Name":"Bench","Kg":42,"Reps":9,"Type":"failure"}]}`))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 204 {
			t.Fatal(res.StatusCode)
		}
	}
	if cache != nil && len(cache.Keys()) != 0 {
		t.Fatal("stale cache")
	}
	var list []Workout
	if json.Unmarshal([]byte(get("journal")), &list) != nil || len(list) != 1 || list[0].Title != "Вечер" || list[0].Sets[0].Type != "failure" {
		t.Fatal(list)
	}
	if !strings.Contains(get("plan?mood=3"), `"Bench":`) {
		t.Fatal("coach did not see journal")
	}
	client.Jar = nil
	if get("journal") != "[]" {
		t.Fatal("journal not isolated")
	}
}
