package main

import (
	"net/http"
)

func (a *app) permissionPreview(w http.ResponseWriter, r *http.Request) {
	if _, ok := a.guard(w, r, "system:user:permission-preview"); !ok {
		return
	}
	userID, ok := parsePathID(r, "userId")
	if !ok {
		writeError(w, 400, 400, "Invalid user id")
		return
	}
	var active, super bool
	if err := a.db.QueryRowContext(r.Context(), `SELECT status=1,is_super_admin=1 FROM sys_user WHERE id=? AND deleted_at IS NULL`, userID).Scan(&active, &super); err != nil {
		writeError(w, 404, 404, "User not found")
		return
	}
	roles := []map[string]any{}
	rows, err := a.db.QueryContext(r.Context(), `SELECT r.id,r.name FROM sys_user_role ur JOIN sys_role r ON r.id=ur.role_id WHERE ur.user_id=? AND r.status=1 AND r.deleted_at IS NULL ORDER BY r.sort_order,r.id`, userID)
	if err != nil {
		writeError(w, 503, 503, "Unable to query roles")
		return
	}
	for rows.Next() {
		var id uint64
		var name string
		if rows.Scan(&id, &name) != nil {
			rows.Close()
			writeError(w, 503, 503, "Unable to query roles")
			return
		}
		roles = append(roles, map[string]any{"id": id, "name": name})
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		writeError(w, 503, 503, "Unable to query roles")
		return
	}
	rows.Close()
	entries := []map[string]any{}
	if !active {
		roles = []map[string]any{}
	} else {
		grants, err := a.access(r.Context(), userID, super)
		if err != nil {
			writeError(w, 503, 503, "Unable to query permissions")
			return
		}
		for _, m := range grants {
			entries = append(entries, map[string]any{"id": m.id, "parentId": nullInt(m.parent), "type": []string{"", "directory", "menu", "permission"}[m.kind], "title": m.title, "permission": nullString(m.permission), "roleIds": m.roles, "source": m.source})
		}
	}
	writeJSON(w, 200, envelope{Code: 0, Message: "success", Data: map[string]any{"userId": userID, "isSuperAdmin": super, "roles": roles, "entries": entries}})
}
