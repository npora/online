import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { test } from 'node:test'
import { prepare } from './prepare-admin-assets.mjs'

function fixture(t, site) {
  const root = mkdtempSync(join(tmpdir(), 'npora-assets-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function put(base, name, value) {
    const path = join(base, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, value)
  }
  const js = site === 'vue' ? 'assets/js/' : 'assets/'
  const css = site === 'vue' ? 'assets/css/' : 'assets/'
  function build(id) {
    const dist = join(root, site + '.' + id, 'dist')
    put(dist, 'sw.js', id)
    put(dist, 'index.html', id)
    put(dist, js + id + '-_j12Ab-1.js', id)
    put(dist, js + 'same-abcdefgh.js', 'same')
    put(dist, css + id + '-_abCD-12.css', id)
    return dist
  }
  const stage = () => mkdtempSync(join(root, 'prepare-'))
  const cache = join(root, site + '-published-assets.json')
  return { build, put, stage, js, css, cache }
}

for (const site of ['vue', 'react']) {
  test(site + ' retains only one generation and never touches candidate output', t => {
    const { build, put, stage, js, css, cache } = fixture(t, site)
    const first = build('first')
    for (const name of ['.env', 'assets/settings.js', 'assets/sw.js', 'assets/private-12345678.json',
      'assets/nested/abc-12345678.js', 'assets/file-12345678.html', js + 'user-12345678.js.map',
      js + 'user-12345678.js.gz']) put(first, name, 'never include')
    const second = build('second')
    const work = stage()
    const run = { site, dist: second, stage: work, deploy: true, readLive: () => 'first' }
    assert.equal(prepare(run), 2)
    const upload = join(work, 'upload')
    assert.equal(readFileSync(join(upload, 'sw.js'), 'utf8'), 'second')
    assert.equal(readFileSync(join(upload, 'index.html'), 'utf8'), 'second')
    assert.ok(existsSync(join(upload, css + 'first-_abCD-12.css')))
    assert.ok(existsSync(join(upload, js + 'first-_j12Ab-1.js')))
    assert.ok(!existsSync(join(second, js + 'first-_j12Ab-1.js')))
    assert.ok(!existsSync(cache))
    renameSync(join(work, 'next.json'), cache)
    rmSync(second, { recursive: true })
    const next = stage()
    const third = build('third')
    assert.equal(prepare({ ...run, dist: third, stage: next, readLive: () => 'second' }), 2)
    assert.ok(existsSync(join(next, 'upload', js + 'second-_j12Ab-1.js')))
    assert.ok(!existsSync(join(next, 'upload', js + 'first-_j12Ab-1.js')))
    assert.equal(prepare({ ...run, dist: third, stage: stage(), deploy: false, readLive: assert.fail }), 2)
    assert.equal(JSON.parse(readFileSync(cache)).files.length, 3)
  })
  test(site + ' fails closed on mismatched deployments and same-path collisions', t => {
    const { build, put, stage, js } = fixture(t, site)
    const dist = build('new')
    const old = build('old')
    put(old, js + 'same-abcdefgh.js', 'conflict')
    const run = readLive => prepare({ site, stage: stage(), dist, deploy: true, readLive })
    assert.throws(() => run(() => 'other'), /Missing matching/)
    assert.throws(() => run(() => 'old'), /Different content/)
    assert.throws(() => run(() => { throw new Error('offline') }), /offline/)
    assert.equal(prepare({ site, stage: stage(), dist, deploy: true, skip: true, readLive: assert.fail }), 0)
  })
}
