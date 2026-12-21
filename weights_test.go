package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWeightScope(t *testing.T) {
	in := weightRequest{Question: "Снизь на 10%", Scope: "Жим", Sets: []plannedSet{
		{Set: Set{Name: "Жим", Kg: 20, Type: "warmup"}},
		{Set: Set{Name: "Жим", Kg: 50}, Done: true},
		{Set: Set{Name: "Жим", Kg: 50}},
		{Set: Set{Name: "Тяга", Kg: 60}},
	}}
	out, ok := localWeights(in)
	if !ok || len(out.Changes) != 1 || out.Changes[0] != (weightChange{Index: 2, Kg: 45}) {
		t.Fatal(out)
	}
	for _, change := range []weightChange{{Index: 0, Kg: 19}, {Index: 1, Kg: 45}, {Index: 3, Kg: 55}, {Index: 2, Kg: 120}, {Index: -1, Kg: 2}, {Index: 9, Kg: 40}} {
		rejected := checkedWeights(in, Plan{}, weightReply{Changes: []weightChange{{Index: 2, Kg: 45}, change}}, false)
		if len(rejected.Changes) > 0 {
			t.Fatal("unsafe batch", change)
		}
	}
}

func TestWeightModel(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `data: {"choices":[{"delta":{"content":"{\"Answer\":\"Сбавим темп\",\"Changes\":[{\"Index\":0,\"Kg\":37.5}]}"}}]}`+"\n\ndata: [DONE]\n\n")
	}))
	defer provider.Close()
	t.Setenv("AI_URL", provider.URL)
	t.Setenv("OPENCODE_API_KEY", "test")
	h := coachServer(func(context.Context, string) ([]Workout, error) { return nil, nil })
	for _, tc := range []struct {
		mood, kg int
		applied  bool
	}{{3, 40, true}, {1, 40, false}, {3, 15, false}, {2, 36, false}} {
		body := fmt.Sprintf(`{"Mood":%d,"Question":"Сегодня не выспался","Sets":[{"Name":"Жим","Kg":%d,"Reps":8}]}`, tc.mood, tc.kg)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("POST", "/api/weights", strings.NewReader(body)))
		var out weightReply
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || (len(out.Changes) > 0) != tc.applied {
			t.Fatal(tc, w.Body.String())
		}
	}
}

func TestWeightPlanFromRange(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct{ Messages []message }
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
		}
		response := `{"Answer":"Стартуй с 40–50 кг, 60 кг не форсируй.","Changes":[]}`
		if len(req.Messages) == 4 {
			response = `{"Answer":"Оставь два повтора в запасе.","Changes":[{"Index":2,"Kg":40},{"Index":3,"Kg":50}]}`
		}
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]string{"content": response}}}})
		fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", chunk)
	}))
	defer provider.Close()
	t.Setenv("AI_URL", provider.URL)
	t.Setenv("OPENCODE_API_KEY", "test")
	in := weightRequest{Auto: true, Scope: "Жим", Mood: 3, Sets: []plannedSet{
		{Set: Set{Name: "Жим", Kg: 20, Type: "warmup"}},
		{Set: Set{Name: "Жим", Kg: 40}, Done: true},
		{Set: Set{Name: "Жим", Kg: 50}},
		{Set: Set{Name: "Жим", Kg: 60}},
		{Set: Set{Name: "Тяга", Kg: 55}},
	}}
	got, err := modelWeights(context.Background(), in, nil, Plan{Week: 1})
	if err != nil || !got.Assigned || len(got.Changes) != 2 || got.Changes[0] != (weightChange{Index: 2, Kg: 40}) || got.Changes[1] != (weightChange{Index: 3, Kg: 50}) {
		t.Fatal(err, got)
	}
	in.Sets[3].Kg = 48
	got, err = modelWeights(context.Background(), in, nil, Plan{Week: 2, Light: true})
	if err != nil || got.Assigned || len(got.Changes) != 0 {
		t.Fatal("increase during deload", err, got)
	}
}

func TestWeight1RMQuestion(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct{ Messages []message }
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
		}
		if !strings.Contains(req.Messages[1].Content, `"estimated1RM":{"Жим":100}`) {
			t.Errorf("missing estimated1RM in context: %s", req.Messages[1].Content)
		}
		response := `{"Answer":"По текущей тренировке твой максимум на 1 раз — около 100 кг, делай со страховкой.","Changes":[]}`
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]string{"content": response}}}})
		fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", chunk)
	}))
	defer provider.Close()
	t.Setenv("AI_URL", provider.URL)
	t.Setenv("OPENCODE_API_KEY", "test")
	in := weightRequest{Question: "Какой максимальный вес я могу взять на раз?", Scope: "Жим", Mood: 4, Sets: []plannedSet{
		{Set: Set{Name: "Жим", Kg: 75, Reps: 10}},
	}}
	got, err := modelWeights(context.Background(), in, nil, Plan{Week: 1})
	if err != nil || !strings.Contains(got.Answer, "100 кг") || len(got.Changes) != 0 {
		t.Fatal(err, got)
	}
}

func TestWeightRepsAndAddSets(t *testing.T) {
	in := weightRequest{Scope: "Жим", Sets: []plannedSet{{Set: Set{Name: "Жим", Kg: 50, Reps: 10}}}}
	out := checkedWeights(in, Plan{Week: 1}, weightReply{
		Answer:  "Подготовка к проходке",
		Changes: []weightChange{{Index: 0, Kg: 60, Reps: 3}},
		AddSets: []Set{{Name: "Жим", Kg: 67.5, Reps: 1}},
	}, false)
	if len(out.Changes) != 1 || out.Changes[0].Reps != 3 || len(out.AddSets) != 1 || out.AddSets[0].Kg != 67.5 {
		t.Fatal(out)
	}
	rejected := checkedWeights(in, Plan{Week: 1}, weightReply{
		AddSets: []Set{{Name: "Чужое упражнение", Kg: 50, Reps: 5}},
	}, false)
	if len(rejected.AddSets) != 0 {
		t.Fatal("should reject unknown exercise in AddSets")
	}
}
