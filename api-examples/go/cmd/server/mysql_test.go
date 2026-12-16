package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"database/sql"
	"encoding/base32"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Explicit opt-in only. Never use a project database or existing credentials.
func TestMySQLFlow(t *testing.T) {
	addr := os.Getenv("NPORA_TEST_MYSQL_ADDR")
	if addr == "" {
		t.Skip("requires disposable loopback MySQL")
	}
	host, port, err := net.SplitHostPort(addr)
	if _, e := strconv.ParseUint(port, 10, 16); err != nil || host != "127.0.0.1" || e != nil {
		t.Fatal("expected 127.0.0.1:port")
	}
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	name := "npora_go_unit_" + hex.EncodeToString(randomBytes(8))
	dsn := "root@tcp(" + addr + ")/"
	root, err := sql.Open("mysql", dsn)
	check(err)
	defer root.Close()
	_, err = root.Exec("CREATE DATABASE " + name + " CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci")
	check(err)
	defer func() { _, err := root.Exec("DROP DATABASE " + name); check(err) }()
	db, err := sql.Open("mysql", dsn+name+"?multiStatements=true")
	check(err)
	defer db.Close()
	files, err := filepath.Glob("../../../../../admin-template/database/mysql/[01][0-9]-*.sql")
	check(err)
	if len(files) != 10 {
		t.Fatal("expected migrations 01-10")
	}
	for _, file := range append(files, "../../../mysql/0001_auth_runtime.sql") {
		body, e := os.ReadFile(file)
		check(e)
		_, e = db.Exec(string(body))
		check(e)
	}
	check(ensureDefaultAdmin(t.Context(), db))
	a := app{db: db, pepper: randomBytes(32), totpKey: randomBytes(32), totpEnabled: true}
	api := a.handler()
	type body = map[string]any
	call := func(path, token string, input body, status int) body {
		t.Helper()
		method := "POST"
		if strings.HasPrefix(path, "PUT ") {
			method = "PUT"
			path = strings.TrimPrefix(path, "PUT ")
		} else if input == nil {
			method = "GET"
		}
		b, _ := json.Marshal(input)
		req := httptest.NewRequest(method, "/api/"+path, bytes.NewReader(b))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		api.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s expected %d got %d", path, status, w.Code)
		}
		if status == 429 && w.Header().Get("Retry-After") == "" {
			t.Fatal("missing Retry-After")
		}
		var res struct{ Data body }
		check(json.Unmarshal(w.Body.Bytes(), &res))
		return res.Data
	}
	admin := call("auth/login", "", body{"username": "admin", "password": "123456"}, 200)["accessToken"].(string)
	if len(call("auth/session", admin, nil, 200)["routes"].([]any)) != 1 {
		t.Fatal("missing menu")
	}
	dept := call("system/departments", admin, body{"name": "Example", "status": 1}, 200)
	updated := call(fmt.Sprintf("PUT system/departments/%.0f", dept["id"]), admin, body{"name": "Example edited", "status": 1}, 200)
	if updated["name"] != "Example edited" || updated["createdAt"] != dept["createdAt"] || updated["children"] == nil || updated["userCount"] != float64(0) {
		t.Fatal("department DTO")
	}
	password := hex.EncodeToString(randomBytes(12))
	id := call("system/users", admin, body{"username": "tester", "password": password, "status": 1, "displayName": "Tester", "departmentId": 1, "roleIds": []int{3}}, 200)["id"]
	if call("system/users?keyword=tester&roleId=3&departmentId=1&status=1", admin, nil, 200)["total"] != float64(1) {
		t.Fatal("unexpected user filter")
	}
	path := fmt.Sprintf("system/users/%.0f/", id)
	edited := call("PUT "+strings.TrimSuffix(path, "/"), admin, body{"displayName": "Tester updated", "status": 1, "roleIds": []int{3}, "departmentId": 1}, 200)
	if edited["username"] != "tester" || edited["departmentName"] == nil || len(edited["roles"].([]any)) != 1 || edited["authenticatorEnabled"] != false {
		t.Fatal("user DTO")
	}
	login := body{"username": "tester", "password": password}
	token := call("auth/login", "", login, 200)["accessToken"].(string)
	call("system/users/1/totp", token, nil, 403)
	setup := call("auth/totp/setup", token, body{"password": password}, 200)
	code := func(secret any, offset int64) string {
		key, err := base32.StdEncoding.DecodeString(secret.(string))
		check(err)
		m := hmac.New(sha1.New, key)
		m.Write(binary.BigEndian.AppendUint64(nil, uint64(time.Now().Unix()/30+offset)))
		sum := m.Sum(nil)
		return fmt.Sprintf("%06d", (binary.BigEndian.Uint32(sum[sum[19]&15:])&0x7fffffff)%1000000)
	}
	if time.Now().UnixMilli()%30000 > 28000 {
		time.Sleep(2 * time.Second)
	}
	first := code(setup["secret"], -1)
	call("auth/totp/enable", token, body{"password": password, "code": first}, 200)
	call("auth/session", token, nil, 401)
	login["totpCode"] = first
	call("auth/login", "", login, 400)
	login["totpCode"] = code(setup["secret"], 0)
	token = call("auth/login", "", login, 200)["accessToken"].(string)
	call("auth/login", "", login, 400)
	call("auth/password/reset", "", body{"username": "tester", "totpCode": code(setup["secret"], 1), "newPassword": password + "a"}, 200)
	call("auth/session", token, nil, 401)
	call(path+"password", admin, body{"currentPassword": "123456", "newPassword": password + "b"}, 200)
	call(path+"totp/setup", admin, body{"password": "123456"}, 409)
	if call("system/audit-logs?actorId=1&result=failure&action=totp_enable", admin, nil, 200)["total"] != float64(1) {
		t.Fatal("missing failure audit")
	}
	for i := 0; i < 6; i++ {
		status := 401
		if i == 5 {
			status = 429
		}
		call("auth/login", "", body{"username": "absent", "password": password}, status)
	}
}

func randomBytes(n int) []byte { b := make([]byte, n); rand.Read(b); return b }
