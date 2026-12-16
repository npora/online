import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { prepare } from './prepare-admin-assets.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
async function live(site, path) {
  const response = await fetch('https://' + site + '.npora.live' + path, {
    signal: AbortSignal.timeout(20000), redirect: 'error', headers: { 'Cache-Control': 'no-cache' }
  })
  assert.equal(response.status, 200, site + path)
  return Buffer.from(await response.arrayBuffer())
}

export async function bootstrap(site, dist, snapshot, read = live) {
  // The service worker includes a random UUID. A rebuild can only seed
  // retention when the entry and every immutable chunk match production.
  const sw = hash(await read(site, '/sw.js'))
  const html = (await read(site, '/login')).toString()
  const entry = readFileSync(dist + '/index.html', 'utf8').match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1]
  assert.ok(entry && html.includes(entry), site + ' entry mismatch, set CF_PREVIOUS_SHA to the published online commit')
  assert.ok(snapshot.files.some(file => '/assets/' + file.name === entry))
  for (let i = 0; i < snapshot.files.length; i += 5) {
    await Promise.all(snapshot.files.slice(i, i + 5).map(async file => {
      assert.equal(hash(await read(site, '/assets/' + file.name)), file.sha256, site + ' ' + file.name)
    }))
  }
  assert.equal(hash(await read(site, '/sw.js')), sw)
  return { ...snapshot, build: sw }
}

if (import.meta.main) {
  const [site, dist, previous] = process.argv.slice(2)
  assert.ok(['vue', 'react'].includes(site))
  const file = '.build/' + site + '-published-assets.json'
  const cache = existsSync(file) && JSON.parse(readFileSync(file))
  if (cache?.build !== hash(await live(site, '/sw.js'))) {
    const stage = '.build/bootstrap-' + site
    mkdirSync(stage)
    prepare({ site, stage, dist: previous || dist, skip: true })
    const snapshot = await bootstrap(site, previous || dist, JSON.parse(readFileSync(stage + '/next.json')))
    writeFileSync(file, JSON.stringify(snapshot))
  }
  const stage = '.build/stage-' + site
  mkdirSync(stage)
  prepare({ site, stage, dist, deploy: true })
}
