package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"regexp"
	"strings"
)

var pathChars = regexp.MustCompile("^[a-zA-Z0-9_/:.-]+$")
var routeName = regexp.MustCompile("^[A-Za-z][A-Za-z0-9_:-]{0,99}$")
var routeParam = regexp.MustCompile(":[a-z0-9_]+")
var reservedName = regexp.MustCompile("(?i)^(login|forgotpassword|layout|dashboard|notfound|routefallback|profile)$")

func validQuery(q json.RawMessage) bool {
	if len(q) == 0 || string(q) == "null" {
		return true
	}
	var fields map[string]any
	if json.Unmarshal(q, &fields) != nil {
		return false
	}
	for key, value := range fields {
		if key == "__proto__" || key == "constructor" || key == "prototype" {
			return false
		}
		switch value.(type) {
		case string, bool, float64:
		default:
			return false
		}
	}
	return true
}
func validPath(p string) bool {
	if len(p) > 255 || !pathChars.MatchString(p) || strings.Contains(p, "//") {
		return false
	}
	for _, part := range strings.Split(p, "/") {
		if part == "." || part == ".." {
			return false
		}
	}
	return true
}
func cleanRoute(p string) string {
	p = strings.TrimSuffix(strings.ToLower(p), "/")
	if p == "" {
		return "/"
	}
	return routeParam.ReplaceAllString(p, ":param")
}

type routeEntry struct {
	parent         uint64
	kind           int
	path, redirect string
	order          uint32
}

func validGraph(nodes map[uint64]routeEntry) bool {
	used := map[string]bool{"/": true, "/404": true, "/login": true, "/forgot-password": true, "/dashboard": true, "/profile": true}
	paths := map[uint64]string{}
	first := map[uint64]uint64{}
	for id, node := range nodes {
		if node.parent != 0 {
			parent, exists := nodes[node.parent]
			if !exists || node.kind == 3 && parent.kind != 2 || node.kind != 3 && parent.kind != 1 {
				return false
			}
		}
		if node.kind == 3 {
			continue
		}
		if node.parent == 0 && !strings.HasPrefix(node.path, "/") {
			return false
		}
		p := node.path
		ancestor := node.parent
		seen := map[uint64]bool{id: true}
		for ancestor != 0 {
			if seen[ancestor] {
				return false
			}
			seen[ancestor] = true
			parent := nodes[ancestor]
			if !strings.HasPrefix(p, "/") {
				p = strings.TrimSuffix(parent.path, "/") + "/" + p
			}
			ancestor = parent.parent
		}
		full := cleanRoute(p)
		if used[full] {
			return false
		}
		used[full] = true
		paths[id] = full
		child, ok := first[node.parent]
		if !ok || node.order < nodes[child].order || node.order == nodes[child].order && id < child {
			first[node.parent] = id
		}
	}
	next := map[string]string{}
	for id, p := range paths {
		n := nodes[id]
		if n.redirect != "" {
			target, _, _ := strings.Cut(n.redirect, "?")
			target, _, _ = strings.Cut(target, "#")
			next[p] = cleanRoute(target)
		} else if child, ok := first[id]; ok && n.kind == 1 {
			next[p] = paths[child]
		}
	}
	for p := range next {
		seen := map[string]bool{}
		for p != "" {
			if seen[p] {
				return false
			}
			seen[p] = true
			p = next[p]
		}
	}
	return true
}

func checkPaths(ctx context.Context, tx *sql.Tx, in *menuInput, id uint64) bool {
	rows, err := tx.QueryContext(ctx, `SELECT id,COALESCE(parent_id,0),type,COALESCE(path,''),COALESCE(redirect,''),sort_order FROM sys_menu WHERE deleted_at IS NULL ORDER BY id FOR UPDATE`)
	if err != nil {
		return false
	}
	defer rows.Close()
	nodes := map[uint64]routeEntry{}
	for rows.Next() {
		var key uint64
		var n routeEntry
		if rows.Scan(&key, &n.parent, &n.kind, &n.path, &n.redirect, &n.order) != nil {
			return false
		}
		nodes[key] = n
	}
	if rows.Err() != nil {
		return false
	}
	if id == 0 {
		id = ^uint64(0)
	}
	n := routeEntry{kind: int(in.Type), order: in.SortOrder}
	if in.ParentID != nil {
		n.parent = *in.ParentID
	}
	if in.Path != nil {
		n.path = *in.Path
	}
	if in.Redirect != nil {
		n.redirect = *in.Redirect
	}
	nodes[id] = n
	return validGraph(nodes)
}
