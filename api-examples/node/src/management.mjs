import { readJson } from './http.mjs'
import { query, transaction } from './db.mjs'

const err = (status, message) => {
  throw Object.assign(new Error(message), { status, code: status })
}
const allowed = (state, permission) => {
  if (!state.permissions.includes('*') && !state.permissions.includes(permission))
    err(403, '没有执行此操作的权限')
}
const idOk = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0
const now = () => Date.now()
function nest(rows, key = 'parent_id') {
  const byId = new Map(
    rows.map((r) => [
      Number(r.id),
      {
        ...r,
        id: Number(r.id),
        parentId: r[key] === null ? null : Number(r[key]),
        sortOrder: Number(r.sort_order),
        status: Number(r.status),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
        children: [],
      },
    ]),
  )
  const roots = []
  for (const r of byId.values()) {
    const p = r.parentId === null ? null : byId.get(r.parentId)
    if (p && p !== r) p.children.push(r)
    else roots.push(r)
  }
  const sort = (list) => {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    for (const item of list) {
      if (!item.children.length) delete item.children
      else sort(item.children)
    }
  }
  sort(roots)
  return roots
}
const auditFields = `id,parent_id,type,title,name,path,component,redirect,route_query,active_menu,icon,permission,visible,always_show,keep_alive,fixed_tab,sort_order,status,created_at,updated_at,deleted_at`
function menuDto(row) {
  return {
    id: Number(row.id),
    parentId: row.parent_id === null ? null : Number(row.parent_id),
    type: Number(row.type),
    title: row.title,
    name: row.name,
    path: row.path,
    component: row.component,
    redirect: row.redirect,
    routeQuery: typeof row.route_query === 'string' ? JSON.parse(row.route_query) : row.route_query,
    activeMenu: row.active_menu,
    icon: row.icon,
    permission: row.permission,
    visible: Number(row.visible) === 1,
    alwaysShow: Number(row.always_show) === 1,
    keepAlive: Number(row.keep_alive) === 1,
    fixedTab: Number(row.fixed_tab) === 1,
    sortOrder: Number(row.sort_order),
    status: Number(row.status),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}
const pageComponents = new Set([
  'dashboard/index',
  'profile/index',
  'examples/form/index',
  'examples/cache/index',
  'examples/table/index',
  'examples/download/index',
  'system/user/index',
  'system/role/index',
  'system/menu/index',
  'system/department/index',
  'system/dict/index',
  'system/audit-log/index',
])
const staticNames = new Set(
  [
    'Login',
    'ForgotPassword',
    'Layout',
    'Dashboard',
    'NotFound',
    'RouteFallback',
    'Profile',
    'ExampleForm',
  ].map((x) => x.toLowerCase()),
)
const staticPaths = ['/', '/login', '/forgot-password', '/dashboard', '/404', '/profile', '/examples/form']
const normalizeRoutePath = (value) => value.toLowerCase().replace(/:[a-z0-9_]+/g, ':param')
const joinRoutePath = (parent, child) =>
  (child.startsWith('/') ? child : `${parent.replace(/\/$/, '')}/${child}`).replace(/\/$/, '') || '/'
function validateMenu(input, allRows, existing) {
  const fields = [
    'parentId',
    'type',
    'title',
    'name',
    'path',
    'component',
    'redirect',
    'routeQuery',
    'activeMenu',
    'icon',
    'permission',
    'visible',
    'alwaysShow',
    'keepAlive',
    'fixedTab',
    'sortOrder',
    'status',
  ]
  if (
    Object.keys(input).some((k) => !fields.includes(k)) ||
    ![1, 2, 3].includes(input.type) ||
    typeof input.title !== 'string' ||
    !input.title.trim() ||
    input.title.length > 100 ||
    !(input.parentId === null || (Number.isSafeInteger(input.parentId) && input.parentId > 0)) ||
    !Number.isSafeInteger(input.sortOrder) ||
    input.sortOrder < 0 ||
    input.sortOrder > 2147483647 ||
    ![0, 1].includes(input.status) ||
    ['visible', 'alwaysShow', 'keepAlive', 'fixedTab'].some((k) => typeof input[k] !== 'boolean')
  )
    err(400, '菜单资料格式错误')
  for (const [key, max] of [
    ['name', 100],
    ['path', 255],
    ['component', 255],
    ['redirect', 255],
    ['activeMenu', 255],
    ['icon', 100],
    ['permission', 150],
  ])
    if (input[key] !== null && (typeof input[key] !== 'string' || input[key].length > max))
      err(400, `字段 ${key} 格式错误`)
  if (
    input.routeQuery !== null &&
    (!input.routeQuery ||
      typeof input.routeQuery !== 'object' ||
      Array.isArray(input.routeQuery) ||
      Object.entries(input.routeQuery).some(
        ([k, v]) =>
          ['__proto__', 'constructor', 'prototype'].includes(k) ||
          !['string', 'number', 'boolean'].includes(typeof v) ||
          (typeof v === 'number' && !Number.isFinite(v)),
      ))
  )
    err(400, '默认 Query 仅允许字符串、数字和布尔值')
  const byId = new Map(allRows.map((r) => [Number(r.id), r]))
  let parent = null
  if (input.parentId !== null) {
    parent = byId.get(Number(input.parentId))
    if (!parent || parent.deleted_at !== null) err(400, '父级菜单不存在')
    const seen = new Set()
    let cursor = Number(input.parentId)
    for (let depth = 0; cursor !== null; depth++) {
      if (cursor === Number(existing?.id) || seen.has(cursor) || depth >= 16)
        err(400, '父级不能指向自身或下级节点，且层级最多 16 层')
      seen.add(cursor)
      const node = byId.get(cursor)
      if (!node || node.deleted_at !== null) err(400, '父级菜单不存在')
      cursor = node.parent_id === null ? null : Number(node.parent_id)
    }
  }
  if (input.type === 3 ? Number(parent?.type) !== 2 : parent && Number(parent.type) !== 1)
    err(400, input.type === 3 ? '按钮必须归属页面' : '目录和页面只能归属目录')
  if (
    existing &&
    Number(existing.type) !== input.type &&
    allRows.some((r) => r.deleted_at === null && Number(r.parent_id) === Number(existing.id))
  )
    err(400, '有子节点时不能更改节点类型')
  if (input.type === 3) {
    if (
      typeof input.permission !== 'string' ||
      !input.permission.trim() ||
      !/^[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)+$/.test(input.permission) ||
      ['name', 'path', 'component', 'redirect', 'routeQuery', 'activeMenu'].some((k) => input[k] !== null)
    )
      err(400, '按钮须归属页面、配置有效权限码且不能配置路由字段')
  } else {
    if (
      typeof input.path !== 'string' ||
      !input.path.trim() ||
      !/^[A-Za-z0-9_/:.-]+$/.test(input.path) ||
      input.path.includes('//') ||
      /(?:^|\/)\.{1,2}(?:\/|$)/.test(input.path)
    )
      err(400, '请输入有效的路由路径')
    if (!parent && !input.path.startsWith('/')) err(400, '顶层路由必须使用绝对路径')
    if (input.permission !== null) err(400, '权限码只配置在按钮节点')
    if (input.type === 1 && (input.component !== null || input.name !== null))
      err(400, '目录不配置组件和路由名称')
    if (
      input.type === 2 &&
      (typeof input.name !== 'string' ||
        !/^([A-Za-z])[A-Za-z0-9_:-]*$/.test(input.name) ||
        !pageComponents.has(input.component) ||
        input.redirect !== null)
    )
      err(400, '页面须提供已登记组件和有效名称，且不能配置重定向')
    if (
      input.redirect !== null &&
      (!input.redirect.startsWith('/') ||
        input.redirect.startsWith('//') ||
        /[\\\s\u0000-\u001f]/.test(input.redirect) ||
        input.redirect.includes('%'))
    )
      err(400, '重定向必须使用站内绝对路径')
  }
  if (
    input.activeMenu !== null &&
    (!input.activeMenu.startsWith('/') ||
      input.activeMenu.startsWith('//') ||
      /[\\\s?#%]/.test(input.activeMenu))
  )
    err(400, '高亮菜单必须是站内绝对路径')
  if (input.name && staticNames.has(input.name.toLowerCase())) err(409, '路由名称与静态路由冲突')
  for (const key of ['name', 'permission'])
    if (
      input[key] &&
      allRows.some(
        (r) => Number(r.id) !== Number(existing?.id) && r[key]?.toLowerCase() === input[key].toLowerCase(),
      )
    )
      err(409, '路由名称或权限码已存在')
  const nodes = [
    ...allRows.filter((r) => Number(r.id) !== Number(existing?.id) && r.deleted_at === null),
    {
      id: Number(existing?.id ?? -1),
      parent_id: input.parentId,
      type: input.type,
      path: input.path,
      redirect: input.redirect,
      sort_order: input.sortOrder,
    },
  ]
  const nodesById = new Map(nodes.map((r) => [Number(r.id), r]))
  const fullPath = (row, visiting = new Set()) => {
    const key = Number(row.id)
    if (visiting.has(key)) err(400, '菜单父级存在循环')
    visiting.add(key)
    if (row.parent_id === null) return joinRoutePath('', row.path || '')
    const p = nodesById.get(Number(row.parent_id))
    if (!p) err(400, '父级菜单不存在')
    return joinRoutePath(fullPath(p, visiting), row.path || '')
  }
  const paths = new Set(staticPaths.map(normalizeRoutePath))
  for (const row of nodes) {
    if (Number(row.type) === 3) continue
    const full = normalizeRoutePath(fullPath(row))
    if (paths.has(full)) err(409, '路由完整路径冲突')
    paths.add(full)
  }
  const redirects = new Map()
  for (const row of nodes.filter((r) => Number(r.type) !== 3)) {
    const first = nodes
      .filter((n) => Number(n.parent_id) === Number(row.id) && Number(n.type) !== 3)
      .sort((a, b) => Number(a.sort_order) - Number(b.sort_order) || Number(a.id) - Number(b.id))[0]
    const target = row.redirect
      ? joinRoutePath('', row.redirect.split(/[?#]/)[0])
      : Number(row.type) === 1 && first
        ? fullPath(first)
        : null
    if (target) redirects.set(normalizeRoutePath(fullPath(row)), normalizeRoutePath(target))
  }
  for (const source of redirects.keys()) {
    const seen = new Set()
    let current = source
    while (redirects.has(current)) {
      if (seen.has(current)) err(400, '重定向不能形成循环')
      seen.add(current)
      current = redirects.get(current)
    }
  }
}
async function menus(req, url, id, actor, state) {
  const action = { GET: 'list', POST: 'create', PUT: 'update', DELETE: 'delete' }[req.method]
  if (!action) err(405, 'Method not allowed')
  allowed(state, `system:menu:${action}`)
  if (req.method === 'GET') {
    const rows = await query(
      `SELECT ${auditFields} FROM sys_menu WHERE deleted_at IS NULL ORDER BY sort_order,id`,
    )
    return nest(rows).map(function map(r) {
      const children = r.children?.map(map)
      const out = menuDto(r)
      if (children?.length) out.children = children
      return out
    })
  }
  if (req.method === 'DELETE') {
    if (!id) err(400, '菜单 ID 缺失')
    return transaction(async (tx) => {
      await tx.query(`SELECT id FROM sys_menu FOR UPDATE`)
      const [row] = await tx.query('SELECT id FROM sys_menu WHERE id=? AND deleted_at IS NULL', [id])
      if (!row) err(404, '菜单不存在')
      const [counts] = await tx.query(
        'SELECT COUNT(*) children FROM sys_menu WHERE parent_id=? AND deleted_at IS NULL',
        [id],
      )
      if (Number(counts.children)) err(409, '请先删除子节点')
      await tx.execute('UPDATE sys_menu SET deleted_at=?,updated_at=? WHERE id=?', [now(), now(), id])
      return null
    })
  }
  if (id && req.method !== 'PUT') err(405, 'Method not allowed')
  if (!id && req.method !== 'POST') err(405, 'Method not allowed')
  const input = await readJson(req, 16384)
  const t = now()
  return transaction(async (tx) => {
    const allRows = await tx.query(`SELECT ${auditFields} FROM sys_menu FOR UPDATE`)
    const existing = id ? allRows.find((r) => Number(r.id) === id && r.deleted_at === null) : null
    if (id && !existing) err(404, '菜单不存在')
    validateMenu(input, allRows, existing)
    const vals = [
      input.parentId,
      input.type,
      input.title.trim(),
      input.name,
      input.path,
      input.component,
      input.redirect,
      input.routeQuery === null ? null : JSON.stringify(input.routeQuery),
      input.activeMenu,
      input.icon,
      input.permission,
      +input.visible,
      +input.alwaysShow,
      +input.keepAlive,
      +input.fixedTab,
      input.sortOrder,
      input.status,
    ]
    let menuId = id
    if (req.method === 'POST') {
      const [result] = await tx.execute(
        `INSERT INTO sys_menu(parent_id,type,title,name,path,component,redirect,route_query,active_menu,icon,permission,visible,always_show,keep_alive,fixed_tab,sort_order,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [...vals, t, t],
      )
      menuId = Number(result.insertId)
    } else
      await tx.execute(
        `UPDATE sys_menu SET parent_id=?,type=?,title=?,name=?,path=?,component=?,redirect=?,route_query=?,active_menu=?,icon=?,permission=?,visible=?,always_show=?,keep_alive=?,fixed_tab=?,sort_order=?,status=?,updated_at=? WHERE id=?`,
        [...vals, t, id],
      )
    const [row] = await tx.query(`SELECT ${auditFields} FROM sys_menu WHERE id=?`, [menuId])
    return menuDto(row)
  })
}

const deptCols = 'id,parent_id,name,code,leader,phone,email,sort_order,status,created_at,updated_at'
function departmentDto(r) {
  return {
    id: Number(r.id),
    parentId: r.parent_id === null ? null : Number(r.parent_id),
    name: r.name,
    code: r.code,
    leader: r.leader,
    phone: r.phone,
    email: r.email,
    sortOrder: Number(r.sort_order),
    status: Number(r.status),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    userCount: Number(r.user_count || 0),
  }
}
async function departments(req, url, id, actor, state, options = false) {
  if (options) {
    if (req.method !== 'GET') err(405, 'Method not allowed')
    if (
      ![
        'system:user:list',
        'system:user:create',
        'system:user:update',
        'system:department:list',
        'system:department:create',
        'system:department:update',
      ].some((p) => state.permissions.includes('*') || state.permissions.includes(p))
    )
      err(403, '没有执行此操作的权限')
  } else {
    const a = { GET: 'list', POST: 'create', PUT: 'update', DELETE: 'delete' }[req.method]
    if (!a) err(405, 'Method not allowed')
    allowed(state, `system:department:${a}`)
  }
  if (req.method === 'GET') {
    const rows = await query(
      `SELECT d.*, (SELECT COUNT(*) FROM sys_user u WHERE u.department_id=d.id AND u.deleted_at IS NULL) user_count FROM sys_department d WHERE d.deleted_at IS NULL ORDER BY d.sort_order,d.id`,
    )
    const byId = new Map(rows.map((r) => [Number(r.id), { ...departmentDto(r), children: [] }]))
    const roots = []
    for (const item of byId.values()) {
      const parent = item.parentId === null ? null : byId.get(item.parentId)
      if (parent && parent !== item) parent.children.push(item)
      else roots.push(item)
    }
    const sort = (list) => {
      list.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      for (const item of list) {
        if (!item.children.length) delete item.children
        else sort(item.children)
      }
    }
    sort(roots)
    return roots
  }
  if (req.method === 'DELETE') {
    const [stats] = await query(
      `SELECT (SELECT COUNT(*) FROM sys_department WHERE parent_id=? AND deleted_at IS NULL) children,(SELECT COUNT(*) FROM sys_user WHERE department_id=? AND deleted_at IS NULL) users`,
      [id, id],
    )
    if (Number(stats.children) || Number(stats.users)) err(409, '部门仍有关联子部门或用户')
    await query('UPDATE sys_department SET deleted_at=?,updated_at=? WHERE id=?', [now(), now(), id])
    return null
  }
  const x = await readJson(req, 16384)
  if (
    Object.keys(x).some(
      (k) => !['parentId', 'name', 'code', 'leader', 'phone', 'email', 'sortOrder', 'status'].includes(k),
    ) ||
    !(x.parentId === null || idOk(x.parentId)) ||
    typeof x.name !== 'string' ||
    !x.name.trim() ||
    x.name.length > 100 ||
    !(x.code === null || (typeof x.code === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x.code))) ||
    !Number.isSafeInteger(x.sortOrder) ||
    x.sortOrder < 0 ||
    ![0, 1].includes(x.status)
  )
    err(400, '部门资料格式错误')
  if (x.parentId !== null) {
    if (id && Number(x.parentId) === Number(id)) err(400, '不能选择自身为父部门')
    const [p] = await query('SELECT id FROM sys_department WHERE id=? AND deleted_at IS NULL', [x.parentId])
    if (!p) err(400, '父部门不存在')
  }
  const t = now()
  if (req.method === 'POST') {
    const result = await query(
      'INSERT INTO sys_department(parent_id,name,code,leader,phone,email,sort_order,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [
        x.parentId,
        x.name.trim(),
        x.code,
        x.leader ?? null,
        x.phone ?? null,
        x.email ?? null,
        x.sortOrder,
        x.status,
        t,
        t,
      ],
    )
    const [r] = await query(`SELECT ${deptCols} FROM sys_department WHERE id=?`, [result.insertId])
    return departmentDto(r)
  }
  await query(
    'UPDATE sys_department SET parent_id=?,name=?,code=?,leader=?,phone=?,email=?,sort_order=?,status=?,updated_at=? WHERE id=? AND deleted_at IS NULL',
    [
      x.parentId,
      x.name.trim(),
      x.code,
      x.leader ?? null,
      x.phone ?? null,
      x.email ?? null,
      x.sortOrder,
      x.status,
      t,
      id,
    ],
  )
  const [r] = await query(`SELECT ${deptCols} FROM sys_department WHERE id=?`, [id])
  return departmentDto(r)
}

export async function managementRoute(req, url, path, id, actor, state) {
  if (path === '/system/menus') return menus(req, url, id, actor, state)
  if (path === '/system/departments' || path === '/system/departments/options')
    return departments(req, url, id, actor, state, path.endsWith('/options'))
  if (path === '/system/dict-types' || /^\/system\/dict-types\/\d+$/.test(path))
    return dictionaryTypes(req, url, id, state)
  const typeMatch = /^\/system\/dict-types\/([1-9]\d*)\/items$/.exec(path)
  if (typeMatch) return dictionaryItems(req, url, Number(typeMatch[1]), id, state)
  const itemMatch = /^\/system\/dict-types\/([1-9]\d*)\/items\/([1-9]\d*)$/.exec(path)
  if (itemMatch) return dictionaryItems(req, url, Number(itemMatch[1]), Number(itemMatch[2]), state)
  const optionMatch = /^\/system\/dictionaries\/([a-z][a-z0-9_]{0,63})$/.exec(path)
  if (optionMatch) {
    if (req.method !== 'GET') err(405, 'Method not allowed')
    const [type] = await query('SELECT id,status FROM sys_dict_type WHERE code=? AND deleted_at IS NULL', [
      optionMatch[1],
    ])
    if (!type) err(404, '字典类型不存在')
    if (Number(type.status) !== 1) return []
    return (
      await query(
        'SELECT label,value,tag_type FROM sys_dict_item WHERE dict_type_id=? AND status=1 AND deleted_at IS NULL ORDER BY sort_order,id',
        [type.id],
      )
    ).map((r) => ({ label: r.label, value: r.value, tagType: r.tag_type }))
  }
  if (path === '/system/audit-logs') return auditLogs(req, url, state)
  return undefined
}

async function dictionaryTypes(req, url, id, state) {
  const actions = { GET: 'list', POST: 'create', PUT: 'update', DELETE: 'delete' }
  const a = actions[req.method]
  if (!a) err(405, 'Method not allowed')
  allowed(state, `system:dict:${a}`)
  const t = now()
  if (req.method === 'GET') {
    const page = Number(url.searchParams.get('page') || 1),
      size = Number(url.searchParams.get('pageSize') || 10)
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(size) || size < 1 || size > 100)
      err(400, '分页参数错误')
    const wh = ['deleted_at IS NULL'],
      v = []
    const k = url.searchParams.get('keyword')?.trim().slice(0, 100)
    if (k) {
      wh.push('(code LIKE ? OR name LIKE ?)')
      v.push(`%${k}%`, `%${k}%`)
    }
    const status = url.searchParams.get('status')
    if (status !== null) {
      if (!['0', '1'].includes(status)) err(400, '状态参数错误')
      wh.push('status=?')
      v.push(Number(status))
    }
    const where = wh.join(' AND '),
      [count] = await query(`SELECT COUNT(*) total FROM sys_dict_type WHERE ${where}`, v),
      rows = await query(
        `SELECT d.*, (SELECT COUNT(*) FROM sys_dict_item i WHERE i.dict_type_id=d.id AND i.deleted_at IS NULL) item_count FROM sys_dict_type d WHERE ${where} ORDER BY sort_order,id LIMIT ? OFFSET ?`,
        [...v, size, (page - 1) * size],
      )
    return {
      list: rows.map((r) => ({
        id: Number(r.id),
        code: r.code,
        name: r.name,
        remark: r.remark,
        sortOrder: Number(r.sort_order),
        status: Number(r.status),
        itemCount: Number(r.item_count),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      })),
      total: Number(count.total),
    }
  }
  if (req.method !== 'POST') {
    const [existing] = await query('SELECT * FROM sys_dict_type WHERE id=? AND deleted_at IS NULL', [id])
    if (!existing) err(404, '字典类型不存在')
    if (req.method === 'DELETE') {
      const [n] = await query(
        'SELECT COUNT(*) total FROM sys_dict_item WHERE dict_type_id=? AND deleted_at IS NULL',
        [id],
      )
      if (Number(n.total)) err(409, '字典类型仍有未删除数据')
      await query('UPDATE sys_dict_type SET deleted_at=?,updated_at=? WHERE id=?', [t, t, id])
      return null
    }
  }
  const x = await readJson(req, 16384)
  if (
    Object.keys(x).some((k) => !['code', 'name', 'remark', 'sortOrder', 'status'].includes(k)) ||
    (req.method === 'POST' && !/^[a-z][a-z0-9_]{0,63}$/.test(x.code || '')) ||
    typeof x.name !== 'string' ||
    !x.name.trim() ||
    x.name.length > 100 ||
    !(
      x.remark === null ||
      x.remark === undefined ||
      (typeof x.remark === 'string' && x.remark.length <= 255)
    ) ||
    !Number.isSafeInteger(x.sortOrder) ||
    x.sortOrder < 0 ||
    ![0, 1].includes(x.status)
  )
    err(400, '字典类型格式错误')
  if (req.method === 'POST') {
    const r = await query(
      'INSERT INTO sys_dict_type(code,name,remark,sort_order,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
      [x.code, x.name.trim(), x.remark ?? null, x.sortOrder, x.status, t, t],
    )
    return dictTypeDto((await query('SELECT *,0 item_count FROM sys_dict_type WHERE id=?', [r.insertId]))[0])
  }
  await query('UPDATE sys_dict_type SET name=?,remark=?,sort_order=?,status=?,updated_at=? WHERE id=?', [
    x.name.trim(),
    x.remark ?? null,
    x.sortOrder,
    x.status,
    t,
    id,
  ])
  return dictTypeDto((await query('SELECT *,0 item_count FROM sys_dict_type WHERE id=?', [id]))[0])
}
function dictTypeDto(r) {
  return {
    id: Number(r.id),
    code: r.code,
    name: r.name,
    remark: r.remark,
    sortOrder: Number(r.sort_order),
    status: Number(r.status),
    itemCount: Number(r.item_count),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}
async function dictionaryItems(req, url, typeId, itemId, state) {
  const [type] = await query('SELECT * FROM sys_dict_type WHERE id=? AND deleted_at IS NULL', [typeId])
  if (!type) err(404, '字典类型不存在')
  const act = { GET: 'list', POST: 'create', PUT: 'update', DELETE: 'delete' }[req.method]
  if (!act) err(405, 'Method not allowed')
  allowed(state, `system:dict-item:${act}`)
  const t = now()
  if (req.method === 'GET') {
    const page = Number(url.searchParams.get('page') || 1),
      size = Number(url.searchParams.get('pageSize') || 10)
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(size) || size < 1 || size > 100)
      err(400, '分页参数错误')
    const wh = ['dict_type_id=?', 'deleted_at IS NULL'],
      v = [typeId],
      k = url.searchParams.get('keyword')?.trim().slice(0, 100)
    if (k) {
      wh.push('(label LIKE ? OR value LIKE ?)')
      v.push(`%${k}%`, `%${k}%`)
    }
    const status = url.searchParams.get('status')
    if (status !== null) {
      if (!['0', '1'].includes(status)) err(400, '状态参数错误')
      wh.push('status=?')
      v.push(Number(status))
    }
    const where = wh.join(' AND '),
      [c] = await query(`SELECT COUNT(*) total FROM sys_dict_item WHERE ${where}`, v),
      rows = await query(
        `SELECT * FROM sys_dict_item WHERE ${where} ORDER BY sort_order,id LIMIT ? OFFSET ?`,
        [...v, size, (page - 1) * size],
      )
    return { list: rows.map(dictItemDto), total: Number(c.total) }
  }
  if (req.method !== 'POST') {
    const [old] = await query(
      'SELECT * FROM sys_dict_item WHERE id=? AND dict_type_id=? AND deleted_at IS NULL',
      [itemId, typeId],
    )
    if (!old) err(404, '字典数据不存在')
    if (req.method === 'DELETE') {
      await query('UPDATE sys_dict_item SET deleted_at=?,updated_at=? WHERE id=?', [t, t, itemId])
      return null
    }
  }
  const x = await readJson(req, 16384)
  if (
    Object.keys(x).some((k) => !['label', 'value', 'tagType', 'remark', 'sortOrder', 'status'].includes(k)) ||
    typeof x.label !== 'string' ||
    !x.label.trim() ||
    x.label.length > 100 ||
    typeof x.value !== 'string' ||
    !x.value ||
    x.value.length > 100 ||
    !['primary', 'success', 'warning', 'danger', 'info'].includes(x.tagType) ||
    !(
      x.remark === null ||
      x.remark === undefined ||
      (typeof x.remark === 'string' && x.remark.length <= 255)
    ) ||
    !Number.isSafeInteger(x.sortOrder) ||
    x.sortOrder < 0 ||
    ![0, 1].includes(x.status)
  )
    err(400, '字典数据格式错误')
  if (req.method === 'POST') {
    const r = await query(
      'INSERT INTO sys_dict_item(dict_type_id,label,value,tag_type,remark,sort_order,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
      [typeId, x.label.trim(), x.value, x.tagType, x.remark ?? null, x.sortOrder, x.status, t, t],
    )
    return dictItemDto((await query('SELECT * FROM sys_dict_item WHERE id=?', [r.insertId]))[0])
  }
  await query(
    'UPDATE sys_dict_item SET label=?,value=?,tag_type=?,remark=?,sort_order=?,status=?,updated_at=? WHERE id=?',
    [x.label.trim(), x.value, x.tagType, x.remark ?? null, x.sortOrder, x.status, t, itemId],
  )
  return dictItemDto((await query('SELECT * FROM sys_dict_item WHERE id=?', [itemId]))[0])
}
function dictItemDto(r) {
  return {
    id: Number(r.id),
    dictTypeId: Number(r.dict_type_id),
    label: r.label,
    value: r.value,
    tagType: r.tag_type,
    remark: r.remark,
    sortOrder: Number(r.sort_order),
    status: Number(r.status),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}
async function auditLogs(req, url, state) {
  if (req.method !== 'GET') err(405, 'Method not allowed')
  allowed(state, 'system:audit-log:list')
  const page = Number(url.searchParams.get('page') || 1),
    size = Number(url.searchParams.get('pageSize') || 10)
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(size) || size < 1 || size > 100)
    err(400, '分页参数错误')
  const wh = ['1=1'],
    v = []
  for (const [key, col] of [
    ['actorId', 'actor_id'],
    ['targetId', 'target_id'],
    ['createdFrom', 'created_at'],
    ['createdTo', 'created_at'],
  ]) {
    const val = url.searchParams.get(key)
    if (val !== null) {
      if (!/^\d+$/.test(val) || !Number.isSafeInteger(Number(val))) err(400, `${key} 参数错误`)
      wh.push(`${col}${key === 'createdTo' ? ' < ' : ' >= '}?`)
      v.push(Number(val))
    }
  }
  const action = url.searchParams.get('action'),
    result = url.searchParams.get('result')
  if (action !== null) {
    if (!['password_reset', 'totp_enable', 'totp_disable', 'role_grant', 'session_revoke'].includes(action))
      err(400, 'action 参数错误')
    wh.push('action=?')
    v.push(action)
  }
  if (result !== null) {
    if (!['success', 'failure'].includes(result)) err(400, 'result 参数错误')
    wh.push('result=?')
    v.push(result)
  }
  if (
    url.searchParams.has('createdFrom') &&
    url.searchParams.has('createdTo') &&
    Number(url.searchParams.get('createdFrom')) >= Number(url.searchParams.get('createdTo'))
  )
    err(400, '开始时间必须早于结束时间')
  const where = wh.join(' AND '),
    [c] = await query(`SELECT COUNT(*) total FROM sys_audit_log WHERE ${where}`, v),
    rows = await query(
      `SELECT id,actor_id,target_type,target_id,action,result,status_code,created_at FROM sys_audit_log WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
      [...v, size, (page - 1) * size],
    )
  return {
    list: rows.map((r) => ({
      id: Number(r.id),
      actorId: Number(r.actor_id),
      targetType: r.target_type,
      targetId: Number(r.target_id),
      action: r.action,
      result: r.result,
      statusCode: Number(r.status_code),
      createdAt: Number(r.created_at),
    })),
    total: Number(c.total),
  }
}
