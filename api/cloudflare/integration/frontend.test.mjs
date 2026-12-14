// Repository-only integration: this file is outside the standalone Worker test entry.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import worker from '../src/index.mjs'
import { pageComponents } from '../src/config/pages.mjs'
import {
  service,
  userInput,
  userFields,
  roleInput,
  departmentInput,
  menuInput,
  password
} from '../tests/helpers/service.mjs'
import {
  createTestServer,
  createStubRouter,
  installMemoryStorage
} from '../../../../admin-template/tests/helpers/environment.mjs'

test('real frontend client/session round-trip against Worker HTTP handlers and SQLite', async (t) => {
  const f = await service(t)
  installMemoryStorage()
  const server = await createTestServer()
  t.after(() => server.close())
  const originalFetch = globalThis.fetch
  const paths = []
  let legacyBackend = false
  globalThis.fetch = (input, init) => {
    const raw = input instanceof Request ? input.url : String(input)
    const url = new URL(raw, 'https://api.example.test')
    const path = url.pathname.replace(/^\/api\//, '/')
    paths.push(path)
    if (legacyBackend && path === '/auth/session') {
      return Promise.resolve(
        Response.json({ code: 404, message: 'Not found', data: null }, { status: 404 })
      )
    }
    return worker.fetch(new Request(url, init), f.env)
  }
  t.after(() => {
    globalThis.fetch = originalFetch
  })
  const load = (path) => server.ssrLoadModule(`/src/${path}`)
  const { dynamicViewPaths } = await load('router/utils/dynamic-route.ts')
  assert.deepEqual(dynamicViewPaths, [...pageComponents].sort())
  const { constantRoutes } = await load('router/routes/constant.ts')
  const router = createStubRouter(constantRoutes)
  const { getSession } = await load('services/session.ts')
  const { tokenStorage } = await load('api/auth/token-storage.ts')
  const session = getSession(router)
  await router.push('/login')
  await session.signIn({ username: 'admin', password })
  assert.deepEqual(paths, ['/auth/login', '/auth/session'])
  assert.equal(router.hasRoute('SystemUser'), true)
  assert.equal(router.hasRoute('SystemDownload'), false)
  assert.equal(router.hasRoute('SystemTable'), false)
  const sessions = await load('api/modules/session.ts')
  const { getPermissionPreview } = await load('api/modules/permission-preview.ts')
  const ownSessions = await sessions.getOwnSessions()
  assert.equal(ownSessions.filter((entry) => entry.current).length, 1)
  const current = ownSessions.find((entry) => entry.current)
  const other = ownSessions.find((entry) => !entry.current)
  assert.deepEqual(await sessions.revokeOwnSession(other.id), { revoked: 1 })
  assert.equal((await f.call('/auth/user', { token: f.admin })).status, 401)
  assert.deepEqual(
    (await sessions.getOwnSessions()).find((entry) => entry.current),
    current
  )
  const preview = await getPermissionPreview(2)
  assert.ok(preview.entries.some((entry) => entry.permission === 'system:user:list'))
  const editorSessions = await sessions.getUserSessions(3)
  assert.equal(editorSessions.length, 1)
  assert.deepEqual(await sessions.revokeUserSession(3, editorSessions[0].id), { revoked: 1 })
  assert.equal((await f.call('/auth/user', { token: f.editor })).status, 401)
  const users = await load('api/modules/user.ts')
  const roles = await load('api/modules/role.ts')
  const { getAuditLogs } = await load('api/modules/audit-log.ts')
  const departments = await load('api/modules/department.ts')
  const menus = await load('api/modules/menu.ts')
  const { request } = await load('api/client.ts')
  const getDashboardOverview = () => request.get('/system/dashboard')
  assert.equal((await getDashboardOverview()).users.total, 3)
  const created = await users.createUser(userInput())
  assert.equal((await users.getUsers({ page: 1, pageSize: 10, keyword: 'new_user' })).total, 1)
  assert.equal(
    (await users.updateUser(created.id, userFields({ displayName: 'Client update' }))).displayName,
    'Client update'
  )
  const role = await roles.createRole(roleInput())
  await roles.updateRole(role.id, roleInput({ name: 'Client role' }))
  const granted = await roles.grantRoleMenus(role.id, [10, 11])
  assert.ok(granted.includes(1))
  assert.deepEqual(new Set(await roles.getRoleMenus(role.id)), new Set(granted))
  assert.equal(router.hasRoute('SystemAuditLog'), true)
  const audit = await getAuditLogs({ page: 1, pageSize: 10, action: 'role_grant' })
  assert.equal(audit.total, 1)
  const [entry] = audit.list
  const filtered = await getAuditLogs({
    page: 1,
    pageSize: 1,
    action: 'role_grant',
    actorId: entry.actorId,
    targetId: entry.targetId,
    createdFrom: entry.createdAt,
    createdTo: entry.createdAt + 1
  })
  assert.deepEqual(filtered, { total: 1, list: [entry] })
  assert.equal(audit.list[0].targetId, role.id)
  assert.equal(audit.list[0].targetType, 'role')
  assert.equal(audit.list[0].result, 'success')
  assert.ok((await roles.getRoleMenuOptions()).length)
  assert.ok((await roles.getRoleOptions()).length)
  const department = await departments.createDepartment(departmentInput())
  await departments.updateDepartment(department.id, departmentInput({ name: 'Client department' }))
  assert.ok((await departments.getDepartments()).length)
  assert.ok((await departments.getDepartmentOptions()).length)
  const menu = await menus.createMenu(menuInput())
  await menus.updateMenu(menu.id, menuInput({ title: 'Client menu' }))
  assert.ok((await menus.getMenus()).length)
  const { getRequestErrorMessage } = await load('api/errors/handling.ts')
  await assert.rejects(users.createUser(userInput()), (error) => {
    assert.match(getRequestErrorMessage(error), /已存在/)
    return true
  })
  await menus.deleteMenu(menu.id)
  await departments.deleteDepartment(department.id)
  await roles.deleteRole(role.id)
  await users.deleteUser(created.id)
  const dictionaries = await load('api/modules/dict.ts')
  const { useDictStore } = await load('store/modules/dict/index.ts')
  const { pinia } = await load('store/index.ts')
  const dictionaryCache = useDictStore(pinia)
  assert.equal(router.hasRoute('SystemDict'), true)
  const dictInput = {
    name: 'Client dictionary',
    code: 'client_dict',
    remark: null,
    sortOrder: 0,
    status: 1
  }
  const dict = await dictionaries.createDictType(dictInput)
  const dictItemInput = {
    label: 'Client option',
    value: '0',
    tagType: 'success',
    remark: null,
    sortOrder: 0,
    status: 1
  }
  const dictItem = await dictionaries.createDictItem(dict.id, dictItemInput)
  assert.equal(
    (await dictionaries.getDictTypes({ page: 1, pageSize: 10, keyword: 'client_dict' })).list[0]
      .itemCount,
    1
  )
  assert.equal(
    (await dictionaries.getDictItems(dict.id, { page: 1, pageSize: 10 })).list[0].value,
    '0'
  )
  assert.equal((await dictionaryCache.load('client_dict'))[0].label, 'Client option')
  await dictionaries.updateDictItem(dict.id, dictItem.id, { ...dictItemInput, label: 'Renamed' })
  assert.equal((await dictionaryCache.load('client_dict', true))[0].label, 'Renamed')
  await dictionaries.updateDictType(dict.id, { ...dictInput, status: 0 })
  assert.deepEqual(await dictionaries.getDictOptions('client_dict'), [])
  await dictionaries.deleteDictItem(dict.id, dictItem.id)
  await dictionaries.deleteDictType(dict.id)
  const oldToken = tokenStorage.get()
  await session.logout()
  assert.equal(tokenStorage.get(), null)
  assert.equal(dictionaryCache.entries.size, 0)
  assert.equal((await f.call('/auth/user', { token: oldToken })).status, 401)
  legacyBackend = true
  paths.length = 0
  await session.signIn({ username: 'viewer', password })
  assert.deepEqual(paths, ['/auth/login', '/auth/session', '/auth/user', '/auth/routes'])
  assert.equal(router.hasRoute('SystemUser'), true)
  assert.equal(router.hasRoute('SystemRole'), false)
  assert.equal(router.hasRoute('SystemDict'), false)
  assert.equal(router.hasRoute('SystemAuditLog'), false)
  await assert.rejects(getAuditLogs({ page: 1, pageSize: 10 }))
  assert.equal((await dictionaries.getDictOptions('sys_notice_type')).length, 2)
  await assert.rejects(roles.getRoles({ page: 1, pageSize: 10 }))
  assert.ok((await getDashboardOverview()).users)
  await session.logout()
})
