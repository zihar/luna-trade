package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func listTemplates(t *testing.T, uid int64) []DrawingTemplate {
	t.Helper()
	w := httptest.NewRecorder()
	handleDrawingTemplatesList(w, reqAsUser("GET", "/api/drawing-templates", "", uid))
	if w.Code != http.StatusOK {
		t.Fatalf("list status=%d", w.Code)
	}
	var got struct {
		Templates []DrawingTemplate `json:"templates"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode: %v (%s)", err, w.Body.String())
	}
	return got.Templates
}

func postTemplate(uid int64, body string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	handleDrawingTemplateSave(w, reqAsUser("POST", "/api/drawing-templates", body, uid))
	return w
}

func TestDrawingTemplatesEmptyIsArray(t *testing.T) {
	storeForAPI(t)
	w := httptest.NewRecorder()
	handleDrawingTemplatesList(w, reqAsUser("GET", "/api/drawing-templates", "", 1))
	if !strings.Contains(w.Body.String(), `"templates":[]`) {
		t.Fatalf("kosong harus [] bukan null: %s", w.Body.String())
	}
}

func TestDrawingTemplatesSaveOverwriteDeletePerUser(t *testing.T) {
	storeForAPI(t)
	if w := postTemplate(1, `{"tool":"trendline","name":" Orange ","style":{"color":"#f90"}}`); w.Code != 200 {
		t.Fatalf("save status=%d %s", w.Code, w.Body.String())
	}
	postTemplate(1, `{"tool":"trendline","name":"Orange","style":{"color":"#000"}}`) // nama sama (sesudah trim) = timpa
	postTemplate(1, `{"tool":"rect","name":"Box","style":{"color":"#111","text":"TPL"}}`)
	postTemplate(2, `{"tool":"trendline","name":"Other","style":{}}`)

	got := listTemplates(t, 1)
	if len(got) != 2 || got[0].Tool != "rect" || got[1].Name != "Orange" || string(got[1].Style) != `{"color":"#000"}` {
		t.Fatalf("list user 1 = %+v", got)
	}
	if len(listTemplates(t, 2)) != 1 {
		t.Fatalf("user 2 tak boleh melihat template user 1")
	}

	w := httptest.NewRecorder()
	handleDrawingTemplateDelete(w, reqAsUser("POST", "/api/drawing-templates/delete", `{"tool":"trendline","name":"Orange"}`, 1))
	if w.Code != 200 {
		t.Fatalf("delete status=%d", w.Code)
	}
	if got := listTemplates(t, 1); len(got) != 1 || got[0].Name != "Box" {
		t.Fatalf("sesudah hapus = %+v", got)
	}
}

func TestDrawingTemplatesValidation(t *testing.T) {
	storeForAPI(t)
	cases := map[string]int{
		`{"tool":"","name":"a","style":{}}`:                                   400,
		`{"tool":"rect","name":"   ","style":{}}`:                             400,
		`{"tool":"rect","name":"` + strings.Repeat("x", 41) + `","style":{}}`: 400,
		`{"tool":"rect","name":"a","style":[1]}`:                              400,
		`{"tool":"rect","name":"a"}`:                                          400,
		`not json`:                                                            400,
		`{"tool":"rect","name":"a","style":{"t":"` + strings.Repeat("y", 17*1024) + `"}}`: 400, // terpotong LimitReader → bad json
		`{"tool":"rect","name":"a","style":{"t":"` + strings.Repeat("y", 16*1024) + `"}}`: 413,
	}
	for body, want := range cases {
		if w := postTemplate(1, body); w.Code != want {
			t.Errorf("body %.40q → %d, mau %d", body, w.Code, want)
		}
	}
}

func TestDrawingTemplatesLimit(t *testing.T) {
	storeForAPI(t)
	for i := 0; i < maxTemplatesPerUser; i++ {
		if w := postTemplate(1, fmt.Sprintf(`{"tool":"rect","name":"t%d","style":{}}`, i)); w.Code != 200 {
			t.Fatalf("#%d status=%d", i, w.Code)
		}
	}
	if w := postTemplate(1, `{"tool":"rect","name":"one-more","style":{}}`); w.Code != http.StatusConflict {
		t.Fatalf("melewati batas → %d, mau 409", w.Code)
	}
	if w := postTemplate(1, `{"tool":"rect","name":"t0","style":{"c":1}}`); w.Code != 200 {
		t.Fatalf("menimpa template yang ada tetap boleh saat penuh → %d", w.Code)
	}
}
