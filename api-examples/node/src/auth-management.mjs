import { readJson } from './http.mjs'
import { query, transaction } from './db.mjs'
import { config } from './config.mjs'
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  makeTotpSecret,
  now,
  sha256,
  totpStep,
  verifyPassword,
} from './security.mjs'

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status, code: status })
}
const allow = (state, p) => {
  if (!state.permissions.includes('*') && !state.permissions.includes(p)) fail(403, '没有执行此操作的权限')
}
const secretUri = (username, secret) =>
  `otpauth://totp/${encodeURIComponent(`Npora Admin:${username}`)}?secret=${secret}&issuer=Npora%20Admin&algorithm=SHA1&digits=6&period=30`
async function status(userId) {
  const [row] = await query('SELECT enabled FROM sys_user_totp WHERE user_id=?', [userId])
  return { available: config.totpEnabled, enabled: Number(row?.enabled || 0) === 1 }
}
async function getSecret(userId) {
  const [r] = await query('SELECT * FROM sys_user_totp WHERE user_id=?', [userId])
  return r
}
async function consumeTotp(binding, code, time = now(), tx = null) {
  if (!binding || Number(binding.enabled) !== 1) return null
  const step = totpStep(decryptSecret(binding.secret_encrypted), code, time)
  if (step === null || step <= Number(binding.last_used_step)) return null
  const sql =
      'UPDATE sys_user_totp SET last_used_step=? WHERE user_id=? AND enabled=1 AND last_used_step<? AND secret_encrypted=?',
    values = [step, binding.user_id, step, binding.secret_encrypted]
  const r = tx ? (await tx.execute(sql, values))[0] : await query(sql, values)
  return r.affectedRows === 1 ? step : null
}
async function selfTotp(req, path, user) {
  if (!config.totpEnabled && path !== '/auth/totp') return fail(404, '验证器功能未启用')
  if (path === '/auth/totp' && req.method === 'GET') return status(user.id)
  const input = await readJson(req)
  if (typeof input.password !== 'string') fail(400, '密码格式错误')
  if (!(await verifyPassword(input.password, user.password_hash))) fail(401, '当前密码错误')
  const previous = await getSecret(user.id)
  if (path === '/auth/totp/setup' && req.method === 'POST') {
    if (previous && Number(previous.enabled) === 1) fail(409, '验证器已绑定')
    const secret = makeTotpSecret(),
      expiry = now() + 300000
    await transaction(async (tx) => {
      const [owner] = await tx.query('SELECT password_hash FROM sys_user WHERE id=? FOR UPDATE', [user.id])
      if (owner?.password_hash !== user.password_hash) fail(409, '密码已更新，请重新登录')
      const [existing] = await tx.query('SELECT enabled FROM sys_user_totp WHERE user_id=? FOR UPDATE', [
        user.id,
      ])
      if (Number(existing?.enabled) === 1) fail(409, '验证器已绑定')
      await tx.execute('DELETE FROM sys_user_totp WHERE user_id=? AND enabled=0', [user.id])
      await tx.execute(
        'INSERT INTO sys_user_totp(user_id,secret_encrypted,enabled,pending_expires_at,credential_fingerprint,last_used_step) VALUES(?,?,0,?,?,-1)',
        [user.id, encryptSecret(secret), expiry, sha256(user.password_hash)],
      )
    })
    return { secret, uri: secretUri(user.username, secret) }
  }
  if (path === '/auth/totp/enable' && req.method === 'POST') {
    if (!config.totpEnabled) fail(404, '验证器功能未启用')
    if (
      !previous ||
      Number(previous.enabled) === 1 ||
      Number(previous.pending_expires_at) <= now() ||
      previous.credential_fingerprint !== sha256(user.password_hash)
    )
      fail(409, '验证器设置已过期，请重新设置')
    const step = totpStep(decryptSecret(previous.secret_encrypted), input.code)
    if (step === null) fail(400, '动态验证码无效')
    await transaction(async (tx) => {
      const [r] = await tx.execute(
        'UPDATE sys_user_totp SET enabled=1,pending_expires_at=NULL,last_used_step=? WHERE user_id=? AND enabled=0 AND pending_expires_at>? AND last_used_step<? AND credential_fingerprint=? AND secret_encrypted=?',
        [step, user.id, now(), step, previous.credential_fingerprint, previous.secret_encrypted],
      )
      if (r.affectedRows !== 1) fail(409, '验证器设置已过期或验证码已使用')
      await tx.execute('DELETE FROM sys_auth_session WHERE user_id=?', [user.id])
      await tx.execute(
        'INSERT INTO sys_audit_log(actor_id,target_type,target_id,action,result,status_code,created_at) VALUES(?,?,?,?,?,?,?)',
        [user.id, 'user', user.id, 'totp_enable', 'success', 200, now()],
      )
    })
    return null
  }
  if (path === '/auth/totp/disable' && req.method === 'POST') {
    if (!previous || Number(previous.enabled) !== 1) fail(409, '验证器未绑定')
    await transaction(async (tx) => {
      const step = await consumeTotp({ ...previous, user_id: user.id }, input.code, now(), tx)
      if (step === null) fail(400, '动态验证码无效或已使用')
      await tx.execute('DELETE FROM sys_user_totp WHERE user_id=?', [user.id])
      await tx.execute('DELETE FROM sys_auth_session WHERE user_id=?', [user.id])
      await tx.execute(
        'INSERT INTO sys_audit_log(actor_id,target_type,target_id,action,result,status_code,created_at) VALUES(?,?,?,?,?,?,?)',
        [user.id, 'user', user.id, 'totp_disable', 'success', 200, now()],
      )
    })
    return null
  }
  fail(404, 'Not found')
}

export async function authManagement(req, path, auth, state) {
  if (
    /^\/system\/users\/\d+\/(?:password|totp(?:\/(?:setup|disable))?)$/.test(path) &&
    req.method === 'GET' &&
    !path.endsWith('/totp')
  )
    fail(405, 'Method not allowed')
  if (path === '/auth/password/reset') {
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const x = await readJson(req)
    const username = typeof x.username === 'string' ? x.username.trim() : ''
    if (
      !/^[A-Za-z][A-Za-z0-9_]{2,63}$/.test(username) ||
      typeof x.totpCode !== 'string' ||
      typeof x.newPassword !== 'string' ||
      x.newPassword.length < 6 ||
      x.newPassword.length > 128
    )
      fail(400, '账号、验证码或新密码格式错误')
    const ip = req.socket.remoteAddress || 'unknown',
      bucket = sha256(`reset:${username.toLowerCase()}:${ip}`),
      t = now()
    await query('DELETE FROM sys_auth_attempt WHERE expires_at<=?', [t])
    await query(
      `INSERT INTO sys_auth_attempt(bucket,attempts,expires_at) VALUES(?,1,?) ON DUPLICATE KEY UPDATE attempts=LEAST(attempts+1,1000000)`,
      [bucket, t + 900000],
    )
    const [attempt] = await query('SELECT attempts FROM sys_auth_attempt WHERE bucket=?', [bucket])
    const [target] = await query('SELECT * FROM sys_user WHERE username=? AND deleted_at IS NULL', [username])
    const binding = target ? await getSecret(target.id) : null
    if (
      !config.totpEnabled ||
      Number(attempt?.attempts) > 5 ||
      !target ||
      Number(target.status) !== 1 ||
      !binding ||
      Number(binding.enabled) !== 1
    )
      fail(401, '账号、验证码或新密码无效')
    const hashed = await hashPassword(x.newPassword)
    await transaction(async (tx) => {
      const step = await consumeTotp({ ...binding, user_id: target.id }, x.totpCode, t, tx)
      if (step === null) fail(401, '账号、验证码或新密码无效')
      await tx.execute('UPDATE sys_user SET password_hash=?,updated_at=? WHERE id=?', [hashed, t, target.id])
      await tx.execute('DELETE FROM sys_auth_session WHERE user_id=?', [target.id])
      await tx.execute(
        'INSERT INTO sys_audit_log(actor_id,target_type,target_id,action,result,status_code,created_at) VALUES(?,?,?,?,?,?,?)',
        [target.id, 'user', target.id, 'password_reset', 'success', 200, t],
      )
    })
    return null
  }
  if (
    path === '/auth/totp' ||
    path === '/auth/totp/setup' ||
    path === '/auth/totp/enable' ||
    path === '/auth/totp/disable'
  )
    return selfTotp(req, path, auth)
  if (path === '/auth/password/change') {
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const x = await readJson(req)
    if (
      typeof x.currentPassword !== 'string' ||
      typeof x.newPassword !== 'string' ||
      x.newPassword.length < 6 ||
      x.newPassword.length > 128
    )
      fail(400, '密码格式错误')
    if (!(await verifyPassword(x.currentPassword, auth.password_hash))) fail(401, '当前密码错误')
    const totp = await getSecret(auth.id),
      t = now(),
      hashed = await hashPassword(x.newPassword)
    await transaction(async (tx) => {
      if (
        Number(totp?.enabled) === 1 &&
        (await consumeTotp({ ...totp, user_id: auth.id }, x.totpCode, t, tx)) === null
      )
        fail(400, '动态验证码无效或已使用')
      await tx.execute('UPDATE sys_user SET password_hash=?,updated_at=? WHERE id=?', [hashed, t, auth.id])
      await tx.execute('DELETE FROM sys_auth_session WHERE user_id=?', [auth.id])
      await tx.execute(
        'INSERT INTO sys_audit_log(actor_id,target_type,target_id,action,result,status_code,created_at) VALUES(?,?,?,?,?,?,?)',
        [auth.id, 'user', auth.id, 'password_reset', 'success', 200, t],
      )
    })
    return null
  }
  const adminPass = /^\/system\/users\/(\d+)\/password$/.exec(path)
  if (adminPass) {
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const targetId = Number(adminPass[1])
    if (!auth.is_super_admin) fail(403, '仅超级管理员可重置密码')
    const x = await readJson(req)
    if (
      typeof x.currentPassword !== 'string' ||
      typeof x.newPassword !== 'string' ||
      x.newPassword.length < 6 ||
      x.newPassword.length > 128
    )
      fail(400, '密码格式错误')
    if (!(await verifyPassword(x.currentPassword, auth.password_hash))) fail(401, '当前密码错误')
    const [target] = await query('SELECT id,is_super_admin FROM sys_user WHERE id=? AND deleted_at IS NULL', [
      targetId,
    ])
    if (!target) fail(404, '用户不存在')
    if (Number(target.is_super_admin) === 1) fail(403, '不能重置其他超级管理员密码')
    const t = now(),
      hash = await hashPassword(x.newPassword)
    await transaction(async (tx) => {
      await tx.execute('UPDATE sys_user SET password_hash=?,updated_at=? WHERE id=?', [hash, t, targetId])
      await tx.execute('DELETE FROM sys_auth_session WHERE user_id=?', [targetId])
      await tx.execute(
        'INSERT INTO sys_audit_log(actor_id,target_type,target_id,action,result,status_code,created_at) VALUES(?,?,?,?,?,?,?)',
        [auth.id, 'user', targetId, 'password_reset', 'success', 200, t],
      )
    })
    return null
  }
  const targetTotp = /^\/system\/users\/(\d+)\/totp(?:\/(setup|disable))?$/.exec(path)
  if (targetTotp) {
    const targetId = Number(targetTotp[1]),
      operation = targetTotp[2]
    if ((!operation && req.method !== 'GET') || (operation && req.method !== 'POST'))
      fail(405, 'Method not allowed')
    if (!auth.is_super_admin) fail(403, '仅超级管理员可管理验证器')
    if (!config.totpEnabled) fail(404, '验证器功能未启用')
    const [target] = await query('SELECT * FROM sys_user WHERE id=? AND status=1 AND deleted_at IS NULL', [
      targetId,
    ])
    if (!target) fail(404, '用户不存在或已停用')
    if (Number(target.is_super_admin) === 1) fail(403, '不能管理其他超级管理员的验证器')
    if (!operation) return status(targetId)
    const x = await readJson(req)
    if (typeof x.password !== 'string' || !(await verifyPassword(x.password, auth.password_hash)))
      fail(401, '当前密码错误')
    const binding = await getSecret(targetId)
    if (operation === 'setup') {
      if (binding && Number(binding.enabled) === 1) fail(409, '验证器已绑定')
      const secret = makeTotpSecret(),
        t = now()
      await transaction(async (tx) => {
        await tx.execute(
          `INSERT INTO sys_user_totp(user_id,secret_encrypted,enabled,pending_expires_at,credential_fingerprint,last_used_step) VALUES(?,?,1,NULL,?,-1) ON DUPLICATE KEY UPDATE secret_encrypted=VALUES(secret_encrypted),enabled=1,pending_expires_at=NULL,credential_fingerprint=VALUES(credential_fingerprint),last_used_step=-1`,
          [targetId, encryptSecret(secret), sha256(target.password_hash)],
        )
        await tx.execute('DELETE FROM sys_auth_session WHERE user_id=?', [targetId])
        await tx.execute(
          'INSERT INTO sys_audit_log(actor_id,target_type,target_id,action,result,status_code,created_at) VALUES(?,?,?,?,?,?,?)',
          [auth.id, 'user', targetId, 'totp_enable', 'success', 200, t],
        )
      })
      return { secret, uri: secretUri(target.username, secret) }
    }
    if (operation === 'disable') {
      if (!binding || Number(binding.enabled) !== 1) fail(409, '验证器未绑定')
      await transaction(async (tx) => {
        const step = await consumeTotp({ ...binding, user_id: targetId }, x.code, now(), tx)
        if (step === null) fail(400, '目标用户动态验证码无效或已使用')
        await tx.execute('DELETE FROM sys_user_totp WHERE user_id=?', [targetId])
        await tx.execute('DELETE FROM sys_auth_session WHERE user_id=?', [targetId])
        await tx.execute(
          'INSERT INTO sys_audit_log(actor_id,target_type,target_id,action,result,status_code,created_at) VALUES(?,?,?,?,?,?,?)',
          [auth.id, 'user', targetId, 'totp_disable', 'success', 200, now()],
        )
      })
      return null
    }
    fail(404, 'Not found')
  }
  return undefined
}

export async function sessionRoute(req, path, auth, state) {
  const own =
    path === '/auth/sessions' ||
    path === '/auth/sessions/others' ||
    /^\/auth\/sessions\/[a-f0-9]{32}$/.test(path)
  const admin = /^\/system\/users\/(\d+)\/sessions(?:\/([a-f0-9]{32}))?$/.exec(path)
  if (!own && !admin) return undefined
  if (req.method === 'GET') {
    if (own && path !== '/auth/sessions') fail(405, 'Method not allowed')
    if (admin) allow(state, 'system:user-session:list')
    const userId = admin ? Number(admin[1]) : Number(auth.id)
    const rows = await query(
      'SELECT public_id,token_hash,created_at,expires_at FROM sys_auth_session WHERE user_id=? AND expires_at>? ORDER BY created_at DESC',
      [userId, now()],
    )
    return rows.map((r) => ({
      id: r.public_id,
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      current: r.token_hash === auth.tokenHash,
    }))
  }
  if (req.method !== 'DELETE') fail(405, 'Method not allowed')
  if (admin) {
    allow(state, 'system:user-session:list')
    allow(state, 'system:user-session:revoke')
    const userId = Number(admin[1]),
      sid = admin[2]
    const [target] = await query('SELECT id,is_super_admin FROM sys_user WHERE id=? AND deleted_at IS NULL', [
      userId,
    ])
    if (!target) fail(404, '用户不存在')
    if (Number(target.is_super_admin) === 1) fail(403, '不能撤销超级管理员会话')
    const revoked = await transaction(async (tx) => {
      const [result] = await tx.execute(
        'DELETE FROM sys_auth_session WHERE user_id=? AND public_id=? AND expires_at>?',
        [userId, sid, now()],
      )
      if (result.affectedRows)
        await tx.execute(
          'INSERT INTO sys_audit_log(actor_id,target_type,target_id,action,result,status_code,created_at) VALUES(?,?,?,?,?,?,?)',
          [auth.id, 'user', userId, 'session_revoke', 'success', 200, now()],
        )
      return Number(result.affectedRows)
    })
    return { revoked }
  }
  if (path === '/auth/sessions/others') {
    const [r] = await query('DELETE FROM sys_auth_session WHERE user_id=? AND token_hash<>?', [
      auth.id,
      auth.tokenHash,
    ])
    return { revoked: Number(r.affectedRows) }
  }
  const sid = path.split('/').at(-1)
  const [session] = await query(
    'SELECT token_hash FROM sys_auth_session WHERE user_id=? AND public_id=? AND expires_at>?',
    [auth.id, sid, now()],
  )
  if (!session) fail(404, '会话不存在')
  if (session.token_hash === auth.tokenHash) fail(409, '不能撤销当前会话')
  const [r] = await query('DELETE FROM sys_auth_session WHERE token_hash=?', [session.token_hash])
  return { revoked: Number(r.affectedRows) }
}

export async function permissionPreview(userId, state) {
  allow(state, 'system:user:permission-preview')
  const [user] = await query(
    'SELECT id,is_super_admin,status FROM sys_user WHERE id=? AND deleted_at IS NULL',
    [userId],
  )
  if (!user) fail(404, '用户不存在')
  const roles = await query(
    `SELECT r.id,r.name,r.status FROM sys_role r JOIN sys_user_role ur ON ur.role_id=r.id WHERE ur.user_id=? AND r.deleted_at IS NULL ORDER BY r.sort_order,r.id`,
    [userId],
  )
  const menus = await query('SELECT * FROM sys_menu WHERE deleted_at IS NULL ORDER BY sort_order,id')
  const grants = await query(
    `SELECT rm.role_id,rm.menu_id FROM sys_role_menu rm JOIN sys_role r ON r.id=rm.role_id WHERE rm.role_id IN (SELECT role_id FROM sys_user_role WHERE user_id=?) AND r.status=1 AND r.deleted_at IS NULL`,
    [userId],
  )
  const roleIdsByMenu = new Map()
  for (const g of grants) {
    if (!roleIdsByMenu.has(Number(g.menu_id))) roleIdsByMenu.set(Number(g.menu_id), [])
    roleIdsByMenu.get(Number(g.menu_id)).push(Number(g.role_id))
  }
  const superAdmin = Number(user.is_super_admin) === 1,
    entries = menus.map((m) => {
      const id = Number(m.id),
        ids = roleIdsByMenu.get(id) || []
      let source = superAdmin ? 'superAdmin' : ids.length ? 'role' : 'inherited'
      if (!superAdmin && !ids.length) {
        let parent = m.parent_id === null ? null : Number(m.parent_id)
        while (parent !== null) {
          if ((roleIdsByMenu.get(parent) || []).length) {
            source = 'inherited'
            break
          }
          const ancestor = menus.find((x) => Number(x.id) === parent)
          parent = ancestor?.parent_id === null || !ancestor ? null : Number(ancestor.parent_id)
        }
      }
      return {
        id,
        parentId: m.parent_id === null ? null : Number(m.parent_id),
        type: Number(m.type) === 1 ? 'directory' : Number(m.type) === 2 ? 'menu' : 'permission',
        title: m.title,
        permission: m.permission,
        roleIds: superAdmin ? [] : ids,
        source,
      }
    })
  return {
    userId: Number(user.id),
    isSuperAdmin: superAdmin,
    roles: roles.filter((r) => Number(r.status) === 1).map((r) => ({ id: Number(r.id), name: r.name })),
    entries: Number(user.status) === 1 ? entries : [],
  }
}
