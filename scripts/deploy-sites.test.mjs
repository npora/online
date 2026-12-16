import test from 'node:test'
import assert from 'node:assert/strict'
import { rollout } from './deploy-sites.mjs'
import { bootstrap } from './deploy-assets.mjs'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const old = { id: 'old', version: 'old' }
const next = { id: 'new', version: 'new' }
const external = { id: 'someone-else', version: 'new' }
const sites = ['pages', 'request', 'vue', 'react', 'www']
function mock() {
  const states = Object.fromEntries(sites.map(site => [site, old]))
  const recovered = []
  return { states, recovered, read: site => states[site], stage() {}, verify() {},
    publish(site) { return states[site] = next },
    rollback(site, before) { recovered.push(site); states[site] = before }
  }
}

test('all five targets verified', async () => {
  const m = mock()
  await rollout(sites, m)
  assert.deepEqual(Object.values(m.states), sites.map(() => next))
})
test('failed staging leaves production untouched', async () => {
  const m = mock()
  m.stage = () => { throw Error('preview failed') }
  await assert.rejects(rollout(sites, m), /preview failed/)
  assert.deepEqual(Object.values(m.states), sites.map(() => old))
})
test('partial publication failure reverts confirmed changes only in reverse', async () => {
  const m = mock()
  m.publish = site => {
    if (site === 'vue') throw Error('upload failed')
    return m.states[site] = next
  }
  await assert.rejects(rollout(sites, m), AggregateError)
  assert.deepEqual(m.recovered, ['request', 'pages'])
})
test('lost response reconciles the current run', async () => {
  const m = mock()
  m.publish = site => { m.states[site] = next; throw Error('timeout') }
  m.reconcile = site => m.states[site]
  await assert.rejects(rollout(sites, m), AggregateError)
  assert.deepEqual(m.recovered, ['pages'])
})
test('external release before activation blocks overwrite', async () => {
  const m = mock()
  m.stage = () => { m.states.request = external }
  await assert.rejects(rollout(sites, m), AggregateError)
  assert.equal(m.states.request, external)
  assert.deepEqual(m.recovered, ['pages'])
})
test('external redeploy of same version is never rolled back', async () => {
  const m = mock()
  m.verify = () => { m.states.react = external; throw Error('health failed') }
  await assert.rejects(rollout(sites, m), AggregateError)
  assert.equal(m.states.react, external)
  assert.deepEqual(m.recovered, ['www', 'vue', 'request', 'pages'])
})
test('rollback mismatch surfaces and remaining recovery continues', async () => {
  const m = mock()
  m.verify = () => { throw Error('health failed') }
  m.rollback = site => { if (site !== 'vue') m.states[site] = old }
  await assert.rejects(rollout(sites, m), error => error.errors[1].message.includes('vue rollback mismatch'))
  assert.equal(m.states.pages, old)
})
test('cold cache requires entry, bytes and stable sw', async t => {
  const dist = mkdtempSync(join(tmpdir(), 'deploy-test-'))
  t.after(() => rmSync(dist, { recursive: true }))
  const html = '<script src="/assets/index-12345678.js"></script>'
  writeFileSync(dist + '/index.html', html)
  const hash = v => createHash('sha256').update(v).digest('hex')
  const snapshot = { files: [{ name: 'index-12345678.js', sha256: hash('content') }] }
  const read = (_, path) => path === '/login' ? html : path === '/sw.js' ? 'sw' : 'content'
  assert.equal((await bootstrap('vue', dist, snapshot, read)).build, hash('sw'))
  await assert.rejects(bootstrap('vue', dist, snapshot, () => 'other'), /entry mismatch/)
  await assert.rejects(bootstrap('vue', dist, snapshot, (s,p) => p.includes('assets') ? 'other' : read(s,p)))
  let count = 0
  await assert.rejects(bootstrap('vue', dist, snapshot, (s,p) => p === '/sw.js' ? String(count++) : read(s,p)))
})
