package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"regexp"
	"slices"
)

type menuGrant struct {
	id                                                        uint64
	parent                                                    sql.NullInt64
	kind                                                      int
	title                                                     string
	name, path, component, redirect, active, icon, permission sql.NullString
	query                                                     []byte
	visible, always, keep, fixed                              bool
	order                                                     int
	roles                                                     []uint64
	source                                                    string
}

var permissionPattern = regexp.MustCompile("^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*)+$")

func (a *app) access(ctx context.Context, userID uint64, super bool) ([]*menuGrant, error) {
	rows, err := a.db.QueryContext(ctx, `SELECT m.id,m.parent_id,m.type,m.title,m.name,m.path,m.component,m.redirect,
 m.route_query,m.active_menu,m.icon,m.visible,m.always_show,m.keep_alive,m.fixed_tab,m.sort_order,m.permission,g.role_id
 FROM sys_menu m LEFT JOIN (
 SELECT rm.menu_id,rm.role_id FROM sys_role_menu rm JOIN sys_role r ON r.id=rm.role_id AND r.status=1 AND r.deleted_at IS NULL
 JOIN sys_user_role ur ON ur.role_id=r.id AND ur.user_id=?
 ) g ON g.menu_id=m.id WHERE m.status=1 AND m.deleted_at IS NULL ORDER BY m.sort_order,m.id,g.role_id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []*menuGrant{}
	for rows.Next() {
		var x menuGrant
		var role sql.NullInt64
		if err = rows.Scan(&x.id, &x.parent, &x.kind, &x.title, &x.name, &x.path, &x.component, &x.redirect, &x.query, &x.active, &x.icon, &x.visible, &x.always, &x.keep, &x.fixed, &x.order, &x.permission, &role); err != nil {
			return nil, err
		}
		if len(list) == 0 || list[len(list)-1].id != x.id {
			list = append(list, &x)
		}
		current := list[len(list)-1]
		if role.Valid && !super {
			current.roles = append(current.roles, uint64(role.Int64))
		}
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	return effectiveGrants(list, super), nil
}

func effectiveGrants(list []*menuGrant, super bool) []*menuGrant {
	byID := map[uint64]*menuGrant{}
	for _, m := range list {
		byID[m.id] = m
	}
	inherited := map[uint64][]uint64{}
	// Only granted pages or buttons seed the route tree. A missing ancestor
	// (including a disabled one) invalidates the whole branch.
	for _, m := range list {
		if m.kind == 1 || (!super && len(m.roles) == 0) || m.kind == 3 && !permissionPattern.MatchString(m.permission.String) {
			continue
		}
		chain := []*menuGrant{}
		for x := m; x != nil && len(chain) < len(list); x = byID[uint64(x.parent.Int64)] {
			if x.kind == 2 && !validComponent(x.component.String) {
				break
			}
			chain = append(chain, x)
			if !x.parent.Valid {
				if x.kind == 3 {
					break
				}
				for _, item := range chain {
					inherited[item.id] = append(inherited[item.id], m.roles...)
				}
				break
			}
			parent := byID[uint64(x.parent.Int64)]
			if parent == nil || x.kind == 3 && parent.kind != 2 || x.kind != 3 && parent.kind != 1 {
				break
			}
		}
	}
	out := []*menuGrant{}
	for _, m := range list {
		sources, ok := inherited[m.id]
		if !ok {
			continue
		}
		m.source = "role"
		if super {
			m.source = "superAdmin"
			m.roles = []uint64{}
		} else if len(m.roles) == 0 {
			slices.Sort(sources)
			m.roles = slices.Compact(sources)
			m.source = "inherited"
		}
		out = append(out, m)
	}
	return out
}

func (a *app) hasPermission(ctx context.Context, userID uint64, permission string) bool {
	grants, err := a.access(ctx, userID, false)
	if err != nil {
		return false
	}
	return slices.ContainsFunc(grants, func(m *menuGrant) bool { return m.kind == 3 && m.permission.String == permission })
}

func dynamicRoutes(list []*menuGrant) ([]map[string]any, error) {
	byID := map[uint64]map[string]any{}
	roots := []map[string]any{}
	for _, m := range list {
		if m.kind == 3 {
			continue
		}
		route := map[string]any{"title": m.title, "path": m.path.String, "hidden": !m.visible, "alwaysShow": m.always, "keepAlive": m.keep, "fixedTab": m.fixed, "order": m.order, "permissions": []map[string]string{}}
		for key, v := range map[string]sql.NullString{"name": m.name, "component": m.component, "icon": m.icon, "activeMenu": m.active, "redirect": m.redirect} {
			if v.Valid {
				route[key] = v.String
			}
		}
		if len(m.query) > 0 {
			var query map[string]any
			if err := json.Unmarshal(m.query, &query); err != nil {
				return nil, err
			}
			if query != nil {
				route["routeQuery"] = query
			}
		}
		byID[m.id] = route
	}
	for _, m := range list {
		if !m.parent.Valid {
			roots = append(roots, byID[m.id])
			continue
		}
		parent := byID[uint64(m.parent.Int64)]
		if m.kind == 3 {
			parent["permissions"] = append(parent["permissions"].([]map[string]string), map[string]string{"name": m.title, "permission": m.permission.String})
		} else {
			children, _ := parent["children"].([]map[string]any)
			parent["children"] = append(children, byID[m.id])
		}
	}
	return roots, nil
}
