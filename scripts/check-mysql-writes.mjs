// Destructive integration test. Only for fresh, disposable local example databases.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

const port = Number(process.argv[2])
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535)
assert.equal(process.env.DISPOSABLE_MYSQL, 'yes', 'Requires an isolated local example database')
let token
async function call(method, path, body, expected = 200) {
  const response = await fetch('http://127.0.0.1:' + port + '/api' + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body && JSON.stringify(body),
  })
  const result = await response.json()
  assert.equal(
    response.status,
    expected,
    method + ' ' + path + ' returned ' + response.status + ' (code ' + result.code + ')',
  )
  if (expected === 200) assert.equal(result.code, 0)
  return result.data
}
const credentials = { username: 'admin', password: '123456' }
token = (await call('POST', '/auth/login', credentials)).accessToken
assert.ok(token)
const session = await call('GET', '/auth/session')
assert.equal(session.user.isSuperAdmin, true)
assert.ok(session.routes.length)
const code = 'qa_' + randomBytes(5).toString('hex')
const dept = {
  parentId: null,
  name: '测试部门',
  code,
  leader: null,
  phone: null,
  email: null,
  status: 1,
  sortOrder: 1,
}
const created = await call('POST', '/system/departments', dept)
assert.ok(created.id > 0)
const path = '/system/departments/' + created.id
try {
  const updated = await call('PUT', path, { ...dept, name: '更新部门' })
  assert.equal(updated.name, '更新部门')
} finally {
  await call('DELETE', path)
}
const role = { code, name: 'QA', description: null, sortOrder: 1, status: 1 }
const { id: roleId } = await call('POST', '/system/roles', { ...role, code })
assert.ok(roleId)
await call('PUT', '/system/roles/' + roleId, { ...role, name: 'QA updated' })
const user = {
  displayName: 'Example',
  departmentId: null,
  roleIds: [roleId],
  status: 1,
  avatar: null,
  email: null,
  mobile: null,
}
const { id: userId } = await call('POST', '/system/users', {
  ...user,
  username: code,
  password: randomBytes(12).toString('hex'),
})
assert.ok(userId)
await call('GET', '/system/users/' + userId + '/permission-preview')
await call('PUT', '/system/users/' + userId, { ...user, displayName: 'QA updated' })
await call('DELETE', '/system/users/' + userId)
await call('DELETE', '/system/roles/' + roleId)
const dict = { code, name: 'QA', remark: null, sortOrder: 1, status: 1 }
const { id: typeId } = await call('POST', '/system/dict-types', { ...dict, code })
assert.ok(typeId)
const typePath = '/system/dict-types/' + typeId
await call('PUT', typePath, { ...dict, name: 'QA updated' })
const item = { label: 'Test', value: 'qa', tagType: 'success', remark: null, sortOrder: 1, status: 1 }
const { id: itemId } = await call('POST', typePath + '/items', item)
assert.ok(itemId)
const itemPath = typePath + '/items/' + itemId
await call('PUT', itemPath, { ...item, label: 'QA updated' })
await call('DELETE', itemPath)
await call('DELETE', typePath)
const menu = {
  parentId: null,
  type: 1,
  title: 'QA',
  name: null,
  path: '/qa-' + code,
  component: null,
  redirect: null,
  routeQuery: null,
  activeMenu: null,
  icon: null,
  permission: null,
  visible: true,
  alwaysShow: false,
  keepAlive: false,
  fixedTab: false,
  sortOrder: 1,
  status: 1,
}
const { id: menuId } = await call('POST', '/system/menus', menu)
assert.ok(menuId)
await call('PUT', '/system/menus/' + menuId, { ...menu, title: 'Updated' })
await call('DELETE', '/system/menus/' + menuId)
// Successful logins must not exhaust the account failure budget.
for (let count = 0; count < 6; count++) {
  await call('POST', '/auth/logout', {})
  token = (await call('POST', '/auth/login', credentials)).accessToken
  assert.ok(token)
}
const setup = await call('POST', '/auth/totp/setup', { password: credentials.password })
assert.ok(setup.secret && setup.uri.startsWith('otpauth://'))
await call('POST', '/auth/logout', {})
await call('GET', '/auth/session', undefined, 401)
console.log(
  'Session, department, role, user and dictionary CRUD, pending TOTP setup, logout and revocation passed:',
  port,
)
