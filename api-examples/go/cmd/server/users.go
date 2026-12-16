package main

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type userInput struct {
	Username     string    `json:"username"`
	Password     string    `json:"password"`
	DisplayName  string    `json:"displayName"`
	Avatar       *string   `json:"avatar"`
	Email        *string   `json:"email"`
	Mobile       *string   `json:"mobile"`
	DepartmentID *uint64   `json:"departmentId"`
	Status       uint8     `json:"status"`
	RoleIDs      *[]uint64 `json:"roleIds"`
}

func (a *app) managedUsers(ctx context.Context, clause string, queryArgs ...any) ([]map[string]any, error) {
	rows, err := a.db.QueryContext(ctx, `SELECT u.id,u.username,u.display_name,u.avatar,u.department_id,u.status,u.is_super_admin,u.last_login_at,u.created_at,u.updated_at,d.name,u.email,u.mobile,COALESCE(t.enabled,0)
		FROM sys_user u LEFT JOIN sys_user_totp t ON t.user_id=u.id LEFT JOIN sys_department d ON d.id=u.department_id AND d.deleted_at IS NULL
		WHERE `+clause+` ORDER BY u.created_at DESC,u.id DESC LIMIT ? OFFSET ?`, queryArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []map[string]any{}
	byID := map[uint64]map[string]any{}
	ids := []any{}
	for rows.Next() {
		var id uint64
		var username, display string
		var avatar, deptName, email, mobile sql.NullString
		var deptID, last, created, updated sql.NullInt64
		var status uint8
		var super bool
		var totpEnabled int
		if err := rows.Scan(&id, &username, &display, &avatar, &deptID, &status, &super, &last, &created, &updated, &deptName, &email, &mobile, &totpEnabled); err != nil {
			return nil, err
		}
		obj := map[string]any{"id": id, "username": username, "displayName": display, "avatar": nullString(avatar), "departmentId": nullInt(deptID), "departmentName": nullString(deptName), "status": status, "isSuperAdmin": super, "authenticatorEnabled": totpEnabled == 1, "lastLoginAt": nullInt(last), "createdAt": created.Int64, "updatedAt": updated.Int64, "email": nullString(email), "mobile": nullString(mobile), "roleIds": []uint64{}, "roles": []map[string]any{}}
		ids = append(ids, id)
		byID[id] = obj
		list = append(list, obj)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(ids) == 0 {
		return list, nil
	}
	marks := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
	rows, err = a.db.QueryContext(ctx, `SELECT ur.user_id,r.id,r.code,r.name,r.status FROM sys_user_role ur JOIN sys_role r ON r.id=ur.role_id WHERE ur.user_id IN (`+marks+`) AND r.deleted_at IS NULL ORDER BY r.sort_order,r.id`, ids...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var uid, id uint64
		var status uint8
		var name, code string
		if err := rows.Scan(&uid, &id, &code, &name, &status); err != nil {
			return nil, err
		}
		obj := byID[uid]
		obj["roleIds"] = append(obj["roleIds"].([]uint64), id)
		obj["roles"] = append(obj["roles"].([]map[string]any), map[string]any{"id": id, "code": code, "name": name, "status": status})
	}
	return list, rows.Err()
}
func (a *app) writeManagedUser(w http.ResponseWriter, r *http.Request, id uint64) {
	list, err := a.managedUsers(r.Context(), "u.id=? AND u.deleted_at IS NULL", id, 1, 0)
	if err != nil || len(list) != 1 {
		writeError(w, 503, 503, "Unable to query user")
		return
	}
	writeJSON(w, 200, envelope{Code: 0, Message: "success", Data: list[0]})
}

var usernamePattern = regexp.MustCompile("^[A-Za-z][A-Za-z0-9_]{2,63}$")
var emailPattern = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

func (in *userInput) valid() bool {
	in.DisplayName = strings.TrimSpace(in.DisplayName)
	if !validName(in.DisplayName) || in.Status > 1 || in.RoleIDs == nil || len(*in.RoleIDs) > 128 {
		return false
	}
	slices.Sort(*in.RoleIDs)
	for i, id := range *in.RoleIDs {
		if id == 0 || i > 0 && id == (*in.RoleIDs)[i-1] {
			return false
		}
	}
	if in.Avatar != nil && *in.Avatar != "" {
		url := strings.ToLower(*in.Avatar)
		if len(url) > 500 || !strings.HasPrefix(url, "http://") && !strings.HasPrefix(url, "https://") {
			return false
		}
	}
	return (in.Email == nil || len(*in.Email) <= 255 && emailPattern.MatchString(*in.Email)) && (in.Mobile == nil || len(*in.Mobile) <= 32)
}
func (a *app) createUser(w http.ResponseWriter, r *http.Request) {
	actor, ok := a.guard(w, r, "system:user:create")
	if !ok {
		return
	}
	var in userInput
	if !decodeJSON(w, r, &in) || utf8.RuneCountInString(in.Password) < 6 || utf8.RuneCountInString(in.Password) > 128 || !in.valid() || !usernamePattern.MatchString(in.Username) {
		writeError(w, 400, 400, "Invalid user")
		return
	}
	if len(*in.RoleIDs) > 0 && !actor.IsSuperAdmin && !a.hasPermission(r.Context(), actor.ID, "system:user:assign-roles") {
		writeError(w, 403, 403, "Role assignment permission required")
		return
	}
	hash, err := a.passwordHash(in.Password)
	if err != nil {
		writeError(w, 500, 500, "Unable to hash password")
		return
	}
	if in.DepartmentID != nil {
		var status uint8
		if err := a.db.QueryRowContext(r.Context(), `SELECT status FROM sys_department WHERE id=? AND deleted_at IS NULL`, *in.DepartmentID).Scan(&status); err != nil || status != 1 {
			writeError(w, 400, 400, "Invalid department")
			return
		}
	}
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, 503, 503, "Unable to create user")
		return
	}
	defer tx.Rollback()
	now := time.Now().UnixMilli()
	res, err := tx.ExecContext(r.Context(), `INSERT INTO sys_user(username,password_hash,display_name,avatar,email,mobile,department_id,status,is_super_admin,created_at,updated_at) VALUES(?,?,?,?,?,?,?, ?,0,?,?)`, in.Username, string(hash), in.DisplayName, in.Avatar, in.Email, in.Mobile, in.DepartmentID, in.Status, now, now)
	if err != nil {
		writeError(w, 409, 409, "Username, email, or mobile is already in use")
		return
	}
	rawID, err := res.LastInsertId()
	if err != nil {
		writeError(w, 503, 503, "Unable to create user")
		return
	}
	id := uint64(rawID)
	if err := replaceUserRoles(r, tx, id, *in.RoleIDs); err != nil {
		writeError(w, 400, 400, "Invalid role assignment")
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, 503, 503, "Unable to create user")
		return
	}
	a.writeManagedUser(w, r, id)
}

func (a *app) updateUser(w http.ResponseWriter, r *http.Request) {
	actor, ok := a.guard(w, r, "system:user:update")
	if !ok {
		return
	}
	id, ok := pathID(r)
	if !ok {
		writeError(w, 400, 400, "Invalid user id")
		return
	}
	var in userInput
	if !decodeJSON(w, r, &in) || in.Username != "" || in.Password != "" || !in.valid() {
		writeError(w, 400, 400, "Invalid user")
		return
	}
	var currentSuper bool
	var priorDept sql.NullInt64
	if err := a.db.QueryRowContext(r.Context(), `SELECT is_super_admin,department_id FROM sys_user WHERE id=? AND deleted_at IS NULL`, id).Scan(&currentSuper, &priorDept); err != nil {
		writeError(w, 404, 404, "User not found")
		return
	}
	if currentSuper && !actor.IsSuperAdmin || (currentSuper || actor.ID == id) && in.Status == 0 {
		writeError(w, 403, 403, "Protected account")
		return
	}
	canAssign := actor.IsSuperAdmin || a.hasPermission(r.Context(), actor.ID, "system:user:assign-roles")
	if !canAssign {
		prior, err := a.managedUsers(r.Context(), "u.id=?", id, 1, 0)
		if err != nil || len(prior) != 1 {
			writeError(w, 503, 503, "Unable to query roles")
			return
		}
		ids := prior[0]["roleIds"].([]uint64)
		slices.Sort(ids)
		if !slices.Equal(ids, *in.RoleIDs) {
			writeError(w, 403, 403, "Role assignment permission required")
			return
		}
	}
	if in.DepartmentID != nil && (!priorDept.Valid || uint64(priorDept.Int64) != *in.DepartmentID) {
		var status uint8
		if err := a.db.QueryRowContext(r.Context(), `SELECT status FROM sys_department WHERE id=? AND deleted_at IS NULL`, *in.DepartmentID).Scan(&status); err != nil || status != 1 {
			writeError(w, 400, 400, "Invalid department")
			return
		}
	}
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, 503, 503, "Unable to update user")
		return
	}
	defer tx.Rollback()
	now := time.Now().UnixMilli()
	res, err := tx.ExecContext(r.Context(), `UPDATE sys_user SET display_name=?,avatar=?,email=?,mobile=?,department_id=?,status=?,updated_at=? WHERE id=? AND deleted_at IS NULL`, in.DisplayName, in.Avatar, in.Email, in.Mobile, in.DepartmentID, in.Status, now, id)
	if err != nil {
		writeError(w, 409, 409, "User data conflicts with another account")
		return
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		writeError(w, 404, 404, "User not found")
		return
	}
	if in.Status == 0 {
		if _, err := tx.ExecContext(r.Context(), "DELETE FROM sys_auth_session WHERE user_id=?", id); err != nil {
			writeError(w, 503, 503, "Unable to revoke user sessions")
			return
		}
	}
	if canAssign {
		if err := replaceUserRoles(r, tx, id, *in.RoleIDs); err != nil {
			writeError(w, 400, 400, "Invalid role assignment")
			return
		}
	}
	if err := tx.Commit(); err != nil {
		writeError(w, 503, 503, "Unable to update user")
		return
	}
	a.writeManagedUser(w, r, id)
}

func (a *app) deleteUser(w http.ResponseWriter, r *http.Request) {
	actor, ok := a.guard(w, r, "system:user:delete")
	if !ok {
		return
	}
	id, ok := pathID(r)
	if !ok {
		writeError(w, 400, 400, "Invalid user id")
		return
	}
	var super bool
	if err := a.db.QueryRowContext(r.Context(), `SELECT is_super_admin FROM sys_user WHERE id=? AND deleted_at IS NULL`, id).Scan(&super); err != nil {
		writeError(w, 404, 404, "User not found")
		return
	}
	if super || actor.ID == id {
		writeError(w, 403, 403, "Cannot delete a super administrator")
		return
	}
	now := time.Now().UnixMilli()
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, 503, 503, "Unable to delete user")
		return
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(r.Context(), `UPDATE sys_user SET deleted_at=?,updated_at=? WHERE id=?`, now, now, id); err != nil {
		writeError(w, 503, 503, "Unable to delete user")
		return
	}
	if _, err = tx.ExecContext(r.Context(), `DELETE FROM sys_auth_session WHERE user_id=?`, id); err != nil {
		writeError(w, 503, 503, "Unable to revoke user sessions")
		return
	}
	if err = tx.Commit(); err != nil {
		writeError(w, 503, 503, "Unable to delete user")
		return
	}
	writeJSON(w, 200, envelope{Code: 0, Message: "success", Data: nil})
}

func replaceUserRoles(r *http.Request, tx *sql.Tx, userID uint64, roleIDs []uint64) error {
	if len(roleIDs) > 128 {
		return sql.ErrNoRows
	}
	if _, err := tx.ExecContext(r.Context(), `DELETE FROM sys_user_role WHERE user_id=?`, userID); err != nil {
		return err
	}
	seen := map[uint64]bool{}
	for _, id := range roleIDs {
		if seen[id] {
			continue
		}
		seen[id] = true
		var status uint8
		if err := tx.QueryRowContext(r.Context(), `SELECT status FROM sys_role WHERE id=? AND deleted_at IS NULL`, id).Scan(&status); err != nil || status != 1 {
			return sql.ErrNoRows
		}
		if _, err := tx.ExecContext(r.Context(), `INSERT INTO sys_user_role(user_id,role_id,created_at) VALUES(?,?,?)`, userID, id, time.Now().UnixMilli()); err != nil {
			return err
		}
	}
	return nil
}

func parseFilterID(q string) (*uint64, bool) {
	if q == "" {
		return nil, true
	}
	v, e := strconv.ParseUint(q, 10, 64)
	if e != nil || v == 0 {
		return nil, false
	}
	return &v, true
}
