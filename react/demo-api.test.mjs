import assert from 'node:assert/strict'
import test from 'node:test'
import { createDemoApi } from './demo-api.mjs'

test('forwards read and write requests to the API for server-side authorization', async () => {
  const env = {}
  const forwarded = []
  const api = createDemoApi({
    fetch(request, passedEnv) {
      assert.equal(passedEnv, env)
      forwarded.push(`${request.method} ${new URL(request.url).pathname}`)
      return new Response(request.method, { status: 200 })
    }
  })
  for (const [method, path] of [
    ['GET', '/system/users'],
    ['HEAD', '/health'],
    ['OPTIONS', '/system/users'],
    ['POST', '/auth/login'],
    ['POST', '/auth/logout'],
    ['POST', '/auth/password/change'],
    ['POST', '/auth/totp/setup'],
    ['POST', '/system/users'],
    ['PATCH', '/system/users/1'],
    ['DELETE', '/system/users/1']
  ]) {
    const response = await api.fetch(new Request(`https://api.example${path}`, { method }), env)
    assert.equal(response.status, 200)
  }
  assert.deepEqual(forwarded, [
    'GET /system/users', 'HEAD /health', 'OPTIONS /system/users',
    'POST /auth/login', 'POST /auth/logout', 'POST /auth/password/change',
    'POST /auth/totp/setup', 'POST /system/users', 'PATCH /system/users/1',
    'DELETE /system/users/1'
  ])
})
