import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preview } from './preview-admin.mjs'

test('Vue and React preview APIs use independent ephemeral databases', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'npora-preview-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'dist'))
  await writeFile(join(dir, 'dist/index.html'), 'candidate')
  let token
  for (const site of ['vue', 'react']) {
    const server = await preview(site, dir)
    t.after(() => server.close())
    const base = 'http://127.0.0.1:' + server.address().port
    assert.equal(await (await fetch(base + '/dashboard')).text(), 'candidate')
    assert.equal((await fetch(base + '/database/')).status, 404)
    assert.equal(
      (
        await fetch(base + '/api/auth/session', {
          headers: { origin: 'https://untrusted.invalid' },
        })
      ).status,
      403,
    )
    const session = (token) =>
      fetch(base + '/api/auth/session', { headers: { authorization: 'Bearer ' + token } })
    if (token) assert.equal((await session(token)).status, 401)
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: '123456' }),
    })
    assert.equal(response.status, 200)
    token = (await response.json()).data.accessToken
    assert.ok(token)
    assert.equal((await session(token)).status, 200)
  }
})
