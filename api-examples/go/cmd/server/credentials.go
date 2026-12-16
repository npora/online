package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"
)

type factor struct {
	encrypted   string
	enabled     bool
	pending     sql.NullInt64
	fingerprint string
	last        int64
}

// The caller holds the user lock until the operation and code consumption commit.
func binding(ctx context.Context, tx *sql.Tx, id uint64) (factor, error) {
	var f factor
	err := tx.QueryRowContext(ctx, "SELECT secret_encrypted,enabled,pending_expires_at,credential_fingerprint,last_used_step FROM sys_user_totp WHERE user_id=? FOR UPDATE", id).Scan(&f.encrypted, &f.enabled, &f.pending, &f.fingerprint, &f.last)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return f, err
}

func (a *app) consume(w http.ResponseWriter, r *http.Request, tx *sql.Tx, id uint64, f factor, code string) bool {
	key, err := a.decryptSecret(f.encrypted)
	if err != nil {
		unavailable(w)
		return false
	}
	step := totpStep(key, code, time.Now().UnixMilli())
	if step < 0 || step <= f.last {
		invalidFactor(w)
		return false
	}
	if _, err = tx.ExecContext(r.Context(), "UPDATE sys_user_totp SET last_used_step=? WHERE user_id=?", step, id); err != nil {
		unavailable(w)
		return false
	}
	return true
}
func invalidFactor(w http.ResponseWriter) {
	writeError(w, 400, 10003, "请输入有效且未使用的动态码")
}

type credentialInput struct {
	Username        string
	Password        string
	CurrentPassword string
	NewPassword     string
	Code            string
	TOTPCode        string
}

func (a *app) credentials(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	w.Header().Set("Cache-Control", "no-store")
	reset := r.URL.Path == "/auth/password/reset"
	admin := r.PathValue("id") != ""
	op := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
	var actor authContext
	var id uint64
	var err error
	var input credentialInput
	if !reset {
		actor, _, err = a.authenticate(r)
		if err != nil {
			writeError(w, 401, 401, "Authentication required")
			return
		}
		id = actor.ID
		if admin {
			var ok bool
			id, ok = parsePathID(r, "id")
			if !ok || !actor.IsSuperAdmin || id == actor.ID {
				writeError(w, 403, 403, "Permission denied")
				return
			}
		}
	}
	name := actor.Username
	if r.Method == "POST" {
		if !decodeJSON(w, r, &input) {
			writeError(w, 400, 400, "Invalid request")
			return
		}

		if reset {
			name = input.Username
		}
		if !a.admit(w, r, "credentials", name) {
			return
		}
		if !reset {
			pass := input.Password
			if op == "change" || op == "password" {
				pass = input.CurrentPassword
			}
			if !a.passwordOK(actor.PasswordHash, pass) {
				writeError(w, 400, 400, "Invalid password")
				return
			}
		}
	}
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		unavailable(w)
		return
	}
	defer tx.Rollback()
	var username, hash string
	var super bool
	query := "SELECT id,username,password_hash,is_super_admin FROM sys_user WHERE status=1 AND deleted_at IS NULL AND "
	predicate := "id=?"
	var arg any = id
	if reset {
		predicate = "username=?"
		arg = input.Username
	}
	err = tx.QueryRowContext(ctx, query+predicate+" FOR UPDATE", arg).Scan(&id, &username, &hash, &super)
	if errors.Is(err, sql.ErrNoRows) {
		if reset {
			invalidFactor(w)
		} else {
			writeError(w, 404, 404, "User not found")
		}
		return
	}
	if err != nil {
		unavailable(w)
		return
	}
	if admin && super {
		writeError(w, 403, 403, "Permission denied")
		return
	}
	if !admin && !reset && actor.PasswordHash != hash {
		writeError(w, 401, 401, "Session expired")
		return
	}
	f, err := binding(ctx, tx, id)
	if err != nil {
		unavailable(w)
		return
	}
	if op == "totp" {
		writeJSON(w, 200, envelope{Message: "success", Data: map[string]bool{"available": a.totpEnabled, "enabled": f.enabled}})
		return
	}
	now := time.Now().UnixMilli()
	var data any
	action := ""
	revoke := true
	switch op {
	case "setup":
		if !a.totpEnabled {
			writeError(w, 404, 404, "Authenticator disabled")
			return
		}
		if f.enabled {
			writeError(w, 409, 409, "Authenticator already enabled")
			return
		}
		secret, encrypted, e := a.newSecret()
		if e != nil {
			unavailable(w)
			return
		}
		var pending any = now + 300000
		if admin {
			pending = nil
			action = "totp_enable"
		} else {
			revoke = false
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO sys_user_totp(user_id,secret_encrypted,enabled,pending_expires_at,credential_fingerprint,last_used_step) VALUES(?,?,?,?,?,-1)
 ON DUPLICATE KEY UPDATE secret_encrypted=?,enabled=?,pending_expires_at=?,credential_fingerprint=?,last_used_step=-1`, id, encrypted, admin, pending, credentialFingerprint(hash), encrypted, admin, pending, credentialFingerprint(hash))
		data = map[string]string{"secret": secret, "uri": "otpauth://totp/" + url.PathEscape("Npora Admin:"+username) + "?secret=" + secret + "&issuer=Npora%20Admin&algorithm=SHA1&digits=6&period=30"}
	case "enable":
		if !a.totpEnabled || f.enabled || f.pending.Int64 <= now || f.fingerprint != credentialFingerprint(hash) {
			writeError(w, 409, 409, "Setup expired")
			return
		}
		if !a.consume(w, r, tx, id, f, input.Code) {
			return
		}
		_, err = tx.ExecContext(ctx, "UPDATE sys_user_totp SET enabled=1,pending_expires_at=NULL WHERE user_id=?", id)
		action = "totp_enable"
	case "disable":
		if !f.enabled {
			writeError(w, 409, 409, "Authenticator not enabled")
			return
		}
		if !a.consume(w, r, tx, id, f, input.Code) {
			return
		}
		_, err = tx.ExecContext(ctx, "DELETE FROM sys_user_totp WHERE user_id=?", id)
		action = "totp_disable"
	case "reset", "change", "password":
		length := utf8.RuneCountInString(input.NewPassword)
		if length < 6 || length > 128 {
			writeError(w, 400, 400, "Invalid password length")
			return
		}
		if reset && !f.enabled {
			invalidFactor(w)
			return
		}
		if !admin && f.enabled && !a.consume(w, r, tx, id, f, input.TOTPCode) {
			return
		}
		newHash, e := a.passwordHash(input.NewPassword)
		if e != nil {
			unavailable(w)
			return
		}
		_, err = tx.ExecContext(ctx, "UPDATE sys_user SET password_hash=?,updated_at=? WHERE id=?", newHash, now, id)
		if admin || reset {
			action = "password_reset"
		}
	default:
		writeError(w, 404, 404, "Unknown operation")
		return
	}
	if err == nil && revoke {
		_, err = tx.ExecContext(ctx, "DELETE FROM sys_auth_session WHERE user_id=?", id)
	}
	if err == nil && action != "" {
		actorID := actor.ID
		if reset {
			actorID = id
		}
		err = insertAudit(ctx, tx, actorID, id, "user", action, 200, now)
	}
	if err != nil || tx.Commit() != nil {
		unavailable(w)
		return
	}
	a.releaseAttempt(r, "credentials", name)
	writeJSON(w, 200, envelope{Message: "success", Data: data})
}
