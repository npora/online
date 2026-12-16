package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (a *app) ownSessions(w http.ResponseWriter, r *http.Request) {
	u, _, err := a.authenticate(r)
	if err != nil {
		writeError(w, 401, 401, "Authentication required")
		return
	}
	list, err := a.sessionList(r.Context(), u.ID, r)
	if err != nil {
		writeError(w, 503, 503, "Unable to query sessions")
		return
	}
	writeJSON(w, 200, envelope{Code: 0, Message: "success", Data: list})
}
func (a *app) sessionList(ctx context.Context, userID uint64, r *http.Request) ([]map[string]any, error) {
	current, err := currentSessionHash(a, r)
	if err != nil {
		return nil, err
	}
	rows, err := a.db.QueryContext(ctx, `SELECT public_id,created_at,expires_at,token_hash FROM sys_auth_session WHERE user_id=? AND expires_at>? ORDER BY created_at DESC`, userID, time.Now().UnixMilli())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, hash string
		var created, expires int64
		if err := rows.Scan(&id, &created, &expires, &hash); err != nil {
			return nil, err
		}
		out = append(out, map[string]any{"id": id, "createdAt": created, "expiresAt": expires, "current": hash == current})
	}
	return out, rows.Err()
}
func (a *app) revokeOwnSession(w http.ResponseWriter, r *http.Request) {
	u, _, err := a.authenticate(r)
	if err != nil {
		writeError(w, 401, 401, "Authentication required")
		return
	}
	id := r.PathValue("sessionId")
	if !validSessionID(id) {
		writeError(w, 400, 400, "Invalid session id")
		return
	}
	current, err := currentSessionHash(a, r)
	if err != nil {
		writeError(w, 401, 401, "Authentication required")
		return
	}
	var currentID string
	if err := a.db.QueryRowContext(r.Context(), `SELECT public_id FROM sys_auth_session WHERE token_hash=?`, current).Scan(&currentID); err != nil {
		writeError(w, 401, 401, "Authentication required")
		return
	}
	if id == currentID {
		writeError(w, 409, 409, "Cannot revoke current session")
		return
	}
	n, err := a.deleteSession(r.Context(), u.ID, id)
	if err != nil {
		writeError(w, 503, 503, "Unable to revoke session")
		return
	}
	if n == 0 {
		writeError(w, 404, 404, "Session not found")
		return
	}
	writeJSON(w, 200, envelope{Code: 0, Message: "success", Data: map[string]int64{"revoked": n}})
}
func (a *app) revokeOtherSessions(w http.ResponseWriter, r *http.Request) {
	u, _, err := a.authenticate(r)
	if err != nil {
		writeError(w, 401, 401, "Authentication required")
		return
	}
	current, err := currentSessionHash(a, r)
	if err != nil {
		writeError(w, 401, 401, "Authentication required")
		return
	}
	res, err := a.db.ExecContext(r.Context(), `DELETE FROM sys_auth_session WHERE user_id=? AND token_hash<>?`, u.ID, current)
	if err != nil {
		writeError(w, 503, 503, "Unable to revoke sessions")
		return
	}
	n, _ := res.RowsAffected()
	writeJSON(w, 200, envelope{Code: 0, Message: "success", Data: map[string]int64{"revoked": n}})
}
func (a *app) deleteSession(ctx context.Context, userID uint64, id string) (int64, error) {
	res, err := a.db.ExecContext(ctx, `DELETE FROM sys_auth_session WHERE user_id=? AND public_id=? AND expires_at>?`, userID, id, time.Now().UnixMilli())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
func validSessionID(id string) bool {
	if len(id) != 32 {
		return false
	}
	_, err := hex.DecodeString(id)
	return err == nil
}
func parsePathID(r *http.Request, key string) (uint64, bool) {
	id, err := strconv.ParseUint(r.PathValue(key), 10, 64)
	return id, err == nil && id > 0
}
func currentSessionHash(a *app, r *http.Request) (string, error) {
	token := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	if token == "" {
		return "", errors.New("missing token")
	}
	sum := sha256.Sum256(append(a.pepper, []byte(token)...))
	return hex.EncodeToString(sum[:]), nil
}
