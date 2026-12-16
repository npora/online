package main

import (
	"database/sql"
	"encoding/base32"
	"slices"
	"strings"
	"testing"
)

func TestFactor(t *testing.T) {
	if totpStep([]byte("12345678901234567890"), "287082", 59000) != 1 {
		t.Fatal("RFC 6238 vector")
	}
	if totpStep([]byte("12345678901234567890"), "287082", 120000) != -1 {
		t.Fatal("stale code")
	}
	a := app{totpKey: make([]byte, 32)}
	secret, encrypted, err := a.newSecret()
	if err != nil {
		t.Fatal(err)
	}
	key, err := a.decryptSecret(encrypted)
	if err != nil || base32.StdEncoding.EncodeToString(key) != secret {
		t.Fatal("secret did not round trip")
	}
	for _, input := range []string{"broken", "..", encrypted + "A"} {
		if _, err = a.decryptSecret(input); err == nil {
			t.Fatal("invalid binding accepted")
		}
	}
	a.totpKey[0] = 1
	if _, err = a.decryptSecret(encrypted); err == nil {
		t.Fatal("wrong key accepted")
	}
}

func TestPassword(t *testing.T) {
	a := app{pepper: make([]byte, 32)}
	pass := strings.Repeat("密", 128)
	hash, err := a.passwordHash(pass)
	if err != nil || !a.passwordOK(hash, pass) || a.passwordOK(hash, pass+"a") {
		t.Fatal("invalid password comparison")
	}
	a.pepper[0] = 1
	if a.passwordOK(hash, pass) {
		t.Fatal("wrong pepper accepted")
	}
}

func TestGrantTree(t *testing.T) {
	folder := &menuGrant{id: 1, kind: 1, title: "System"}
	page := &menuGrant{id: 2, kind: 2, parent: sql.NullInt64{Int64: 1, Valid: true}, component: sql.NullString{String: "system/user/index", Valid: true}}
	button := &menuGrant{id: 3, kind: 3, parent: sql.NullInt64{Int64: 2, Valid: true}, permission: sql.NullString{String: "system:user:list", Valid: true}, roles: []uint64{9}}
	if len(effectiveGrants([]*menuGrant{page, button}, false)) != 0 {
		t.Fatal("missing ancestor")
	}
	grants := effectiveGrants([]*menuGrant{button, page, folder}, false)
	if len(grants) != 3 || !slices.Equal(folder.roles, []uint64{9}) || folder.source != "inherited" || button.source != "role" {
		t.Fatal("grant sources")
	}
	routes, err := dynamicRoutes(grants)
	if err != nil || len(routes) != 1 || routes[0]["title"] != "System" || len(routes[0]["children"].([]map[string]any)) != 1 {
		t.Fatal("route hierarchy")
	}
	page.component.String = "unknown"
	if len(effectiveGrants([]*menuGrant{button, page, folder}, true)) != 0 {
		t.Fatal("unknown component")
	}
}

func TestMenuValidation(t *testing.T) {
	nodes := map[uint64]routeEntry{1: {kind: 1, path: "/catalog"}, 2: {kind: 2, path: "items/:id", parent: 1}}
	if !validGraph(nodes) {
		t.Fatal("valid child path rejected")
	}
	nodes[3] = routeEntry{kind: 2, path: "/CATALOG/items/:key/"}
	if validGraph(nodes) {
		t.Fatal("duplicate parameter path")
	}
	nodes[3] = routeEntry{kind: 2, path: "/dashboard"}
	if validGraph(nodes) {
		t.Fatal("static path collision")
	}
	nodes[3] = routeEntry{kind: 1, path: "/other", redirect: "/catalog"}
	nodes[1] = routeEntry{kind: 1, path: "/catalog", redirect: "/other"}
	if validGraph(nodes) {
		t.Fatal("redirect cycle")
	}
	if !validQuery([]byte(`{"page":2,"enabled":true}`)) || validQuery([]byte(`{"nested":{}}`)) || validQuery([]byte(`{"__proto__":"test"}`)) {
		t.Fatal("query validation")
	}
}
