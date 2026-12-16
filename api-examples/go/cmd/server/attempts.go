package main

import (
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Count attempts before expensive password checks, using the direct peer only.
func (a *app) admit(w http.ResponseWriter, r *http.Request, action, username string) bool {
	keys := attemptKeys(r, action, username)

	ctx := r.Context()
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		unavailable(w)
		return false
	}
	defer tx.Rollback()
	now := time.Now().UnixMilli()
	retry := int64(0)
	if _, err = tx.ExecContext(ctx, "DELETE FROM sys_auth_attempt WHERE expires_at <= ? LIMIT 100", now); err != nil {
		unavailable(w)
		return false
	}
	for i, bucket := range keys {
		_, err = tx.ExecContext(ctx, `INSERT INTO sys_auth_attempt(bucket,attempts,expires_at) VALUES (?,1,?)
 ON DUPLICATE KEY UPDATE attempts=IF(expires_at<=?,1,LEAST(attempts+1,1000000)),expires_at=IF(expires_at<=?,?,expires_at)`, bucket, now+900000, now, now, now+900000)
		if err != nil {
			unavailable(w)
			return false
		}
		var attempts, expiry int64
		if err = tx.QueryRowContext(ctx, "SELECT attempts,expires_at FROM sys_auth_attempt WHERE bucket=?", bucket).Scan(&attempts, &expiry); err != nil {
			unavailable(w)
			return false
		}
		if attempts > []int64{30, 5}[i] {
			retry = max(retry, (expiry-now+999)/1000)
		}
	}
	if err = tx.Commit(); err != nil {
		unavailable(w)
		return false
	}
	if retry > 0 {
		w.Header().Set("Retry-After", strconv.FormatInt(retry, 10))
		writeError(w, 429, 429, "尝试次数过多，请稍后再试")
		return false
	}
	return true
}

func unavailable(w http.ResponseWriter) {
	writeError(w, 503, 503, "Authentication service unavailable")
}

func attemptKeys(r *http.Request, action, username string) [2]string {
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = "unknown"
	}
	return [2]string{credentialFingerprint(action + ":ip:" + ip), credentialFingerprint(action + ":account-ip:" + strings.ToLower(username) + ":" + ip)}
}

// Release only this successful reservation. Never wipe concurrent failures.
func (a *app) releaseAttempt(r *http.Request, action, username string) {
	keys := attemptKeys(r, action, username)
	_, _ = a.db.ExecContext(r.Context(), "UPDATE sys_auth_attempt SET attempts=attempts-1 WHERE bucket IN (?,?) AND attempts>0", keys[0], keys[1])
}
