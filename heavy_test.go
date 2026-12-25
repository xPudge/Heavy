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
	p = recommend(items, 5, now.AddDate(0, 0, 7))
	if !p.Light || p.Week != 2 || p.Suggestions[exercise].Kg != 40 || p.Count != 2 {
		t.Fatal(p)
	}
	if recommend(items, 3, now.AddDate(0, 0, 14)).Light {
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

func TestMultiUserAuth(t *testing.T) {
	storage := &store{memory: make(map[string][]Workout)}
	journal := httptest.NewServer(journalServer(storage))
	defer journal.Close()
	coach := httptest.NewServer(coachServer(remoteHistory))
	defer coach.Close()
	api := httptest.NewServer(gateway(proxy(journal.URL), proxy(coach.URL)))
	defer api.Close()

	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar}
	postJSON := func(path, body string) int {
		res, err := client.Post(api.URL+"/api/"+path, "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	getStr := func(path string) string {
		res, err := client.Get(api.URL + "/api/" + path)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(res.Body)
		res.Body.Close()
		return strings.TrimSpace(string(b))
	}

	if postJSON("auth/register", `{"Username":"alice","Password":"secret1"}`) != 200 {
		t.Fatal("register alice failed")
	}
	if postJSON("auth/register", `{"Username":"alice","Password":"secret2"}`) != 409 {
		t.Fatal("expected duplicate username 409")
	}
	if postJSON("journal", `{"ID":"alice001","Title":"Alice Day","Mood":4,"Sets":[{"Name":"Bench","Kg":60,"Reps":8}]}`) != 204 {
		t.Fatal("alice save failed")
	}
	if !strings.Contains(getStr("journal"), "Alice Day") {
		t.Fatal("alice should see her workout")
	}
	if postJSON("templates", `[{"id":"t1","title":"Грудь","groups":[{"Name":"Bench","rows":[{"Kg":60,"Reps":8}]}]}]`) != 204 {
		t.Fatal("alice save templates failed")
	}
	if !strings.Contains(getStr("templates"), "Грудь") {
		t.Fatal("alice should see her templates")
	}
	if postJSON("auth/logout", `{}`) != 204 {
		t.Fatal("logout failed")
	}
	if postJSON("auth/register", `{"Username":"bob","Password":"secret2"}`) != 200 {
		t.Fatal("register bob failed")
	}
	if getStr("journal") != "[]" || getStr("templates") != "[]" {
		t.Fatal("bob should not see alice workouts or templates")
	}
	if postJSON("auth/login", `{"Username":"alice","Password":"wrong"}`) != 401 {
		t.Fatal("expected 401 on wrong password")
	}
	if postJSON("auth/login", `{"Username":"alice","Password":"secret1"}`) != 200 {
		t.Fatal("alice login failed")
	}
	if !strings.Contains(getStr("journal"), "Alice Day") {
		t.Fatal("alice should see her workout after re-login")
	}
	req, _ := http.NewRequest("DELETE", api.URL+"/api/journal?id=alice001", nil)
	res, err := client.Do(req)
	if err != nil || res.StatusCode != 204 {
		t.Fatal("delete workout failed", err, res)
	}
	res.Body.Close()
	if getStr("journal") != "[]" {
		t.Fatal("deleted workout still present")
	}
}
