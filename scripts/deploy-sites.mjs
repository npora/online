import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, renameSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { checkSites } from './health-sites.mjs'

const sites = ['pages', 'request', 'vue', 'react', 'www']
const pages = '/pages/projects/npora'
const config = site => JSON.parse(readFileSync(site + '/wrangler.jsonc'))
const path = site => '/workers/scripts/' + config(site).name + '/deployments'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const equal = (current, expected) => current.id === expected.id && current.version === expected.version

// A failed publish can leave a committed change. Reconcile only via a unique
// deployment receipt (or the run annotation for a lost Worker response).
export async function rollout(targets, { read, publish, rollback, verify, stage, reconcile }) {
  const previous = new Map()
  const changed = []
  for (const site of targets) previous.set(site, await read(site))
  await stage()
  try {
    for (const site of targets) {
      const before = previous.get(site)
      assert.ok(equal(await read(site), before), site + ' changed before release')
      let next
      try {
        next = await publish(site)
      } catch (error) {
        const actual = await reconcile?.(site)
        if (actual && !equal(actual, before)) changed.push({ site, before, next: actual })
        throw error
      }
      if (!equal(next, before)) changed.push({ site, before, next })
      assert.ok(equal(await read(site), next), site + ' publication not confirmed')
    }
    await verify()
  } catch (error) {
    const failures = [error]
    for (const { site, before, next } of changed.reverse()) {
      try {
        const now = await read(site)
        if (equal(now, before)) continue
        assert.ok(equal(now, next), site + ' changed externally, refusing rollback')
        await rollback(site, before)
        assert.equal((await read(site)).version, before.version, site + ' rollback mismatch')
        console.log(site, 'rollback verified')
      } catch (failure) { failures.push(failure) }
    }
    throw new AggregateError(failures, 'Publication failed. Inspect recovery results.')
  }
}

async function api(resource, body) {
  const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' +
    process.env.CLOUDFLARE_ACCOUNT_ID + resource, {
    method: body ? 'POST' : 'GET',
    redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const data = await response.json()
  if (!response.ok || !data.success) throw Error(resource + ' failed ' + response.status + ' ' +
    data.errors?.map(e => e.code).join(','))
  return data.result
}

async function read(site) {
  if (site === 'pages') {
    const p = await api(pages)
    assert.equal(p.production_branch, 'main')
    const d = p.canonical_deployment
    assert.ok(d.id && d.environment === 'production' && d.latest_stage.status === 'success')
    return { id: d.id, version: d.id, message: d.deployment_trigger.metadata.commit_message }
  }
  const d = (await api(path(site))).deployments[0]
  assert.ok(d.id && d.versions.length === 1 && d.versions[0].percentage === 100 && d.versions[0].version_id)
  return { id: d.id, version: d.versions[0].version_id, message: d.annotations?.['workers/message'] }
}

async function retry(check) {
  for (let tries = 0; ; tries++) {
    try { return await check() } catch (error) {
      if (tries === 5) throw error
      await delay(5000)
    }
  }
}

async function get(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'Cache-Control': 'no-cache' } })
  assert.equal(response.status, 200, url)
  return Buffer.from(await response.arrayBuffer())
}

function wrangler(key, cwd, args, type) {
  const out = resolve('.build/' + key + '.jsonl')
  execFileSync(resolve('node_modules/.bin/wrangler'), args, {
    cwd, stdio: 'inherit', timeout: 240000,
    env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: out }
  })
  const entry = readFileSync(out, 'utf8').trim().split('\n').map(line => JSON.parse(line)).findLast(e => e.type === type)
  assert.ok(entry, 'Missing Wrangler receipt for ' + key)
  return entry
}

async function main() {
  assert.equal(process.env.GITHUB_REF, 'refs/heads/main')
  assert.equal(process.env.GITHUB_REPOSITORY, 'npora/online')
  assert.ok(process.env.CLOUDFLARE_API_TOKEN && /^[0-9a-f]{32}$/.test(process.env.CLOUDFLARE_ACCOUNT_ID))
  const mark = 'online-' + process.env.GITHUB_RUN_ID + '-' + process.env.GITHUB_RUN_ATTEMPT
  const dir = process.env.REQUEST_SITE_DIR
  const build = readFileSync(dir + '/dist/build.json')
  const versions = {}
  function deployPages(branch) {
    const d = wrangler(branch, dir, ['pages', 'deploy', 'dist', '--project-name', 'npora',
      '--branch', branch, '--commit-hash', JSON.parse(build).sourceRevision,
      '--commit-message', mark, '--commit-dirty=true'], 'pages-deploy-detailed')
    assert.ok(d.deployment_id && d.pages_project === 'npora')
    assert.equal(d.environment, branch === 'main' ? 'production' : 'preview')
    return d
  }
  async function stage() {
    for (const site of ['vue', 'react']) {
      const cache = JSON.parse(readFileSync('.build/' + site + '-published-assets.json'))
      assert.equal(digest(await get('https://' + site + '.npora.live/sw.js')), cache.build, site + ' stale PWA cache')
    }
    const preview = deployPages(mark)
    assert.match(preview.url, /^https:\/\/[a-z0-9-]+\.npora\.pages\.dev$/)
    await retry(async () => assert.ok((await get(preview.url + '/build.json')).equals(build)))
    for (const site of sites.slice(1)) {
      const args = ['versions', 'upload', '--config', 'wrangler.jsonc', '--message', mark]
      if (site === 'vue' || site === 'react') args.push('--assets', resolve('.build/stage-' + site + '/upload'))
      const result = wrangler(site, site, args, 'version-upload')
      assert.ok(result.version_id && result.worker_name === config(site).name)
      versions[site] = result.version_id
    }
  }
  async function activate(site, version, message) {
    const d = await api(path(site), { strategy: 'percentage', versions: [{ version_id: version, percentage: 100 }],
      annotations: { 'workers/message': message } })
    assert.ok(d.id)
    return { id: d.id, version }
  }
  async function verify() {
    await retry(async () => {
      assert.ok((await get('https://request.npora.live/build.json')).equals(build), 'Request build mismatch')
      for (const site of ['vue', 'react']) {
        const sw = await get('https://' + site + '.npora.live/sw.js')
        assert.ok(sw.equals(readFileSync('.build/stage-' + site + '/upload/sw.js')), site + ' service worker mismatch')
      }
      for (const item of await checkSites()) assert.ok(!item.error, item.path + ' ' + item.error)
    })
    for (const site of ['vue', 'react']) {
      renameSync('.build/stage-' + site + '/next.json', '.build/' + site + '-published-assets.json')
    }
  }
  await rollout(sites, { stage, read, verify,
    async publish(site) {
      if (site !== 'pages') return activate(site, versions[site], mark)
      const id = deployPages('main').deployment_id
      return { id, version: id }
    },
    async reconcile(site) {
      const actual = await read(site)
      if (actual.message === mark && (site === 'pages' || actual.version === versions[site])) return actual
    },
    rollback(site, before) {
      if (site === 'pages') return api(pages + '/deployments/' + encodeURIComponent(before.id) + '/rollback', {})
      return activate(site, before.version, 'recover-' + mark)
    }
  })
}

if (import.meta.main) await main()
