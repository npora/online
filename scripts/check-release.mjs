// Read-only. Compare public releases and deployed assets against the pinned candidates.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) })
  assert.equal(res.status, 200, url + ' returned ' + res.status)
  assert.ok(res.url.startsWith('https://'), url + ' redirected to HTTP')
  return res
}
const json = async url => (await get(url)).json()
const github = 'https://api.github.com/repos/npora/'
async function release(repo, site) {
  const { tag_name: tag } = await json(github + repo + '/releases/latest')
  const version = tag.match(/(?:^v|@)(\d+\.\d+\.\d+)$/)?.[1]
  assert.ok(version, 'Unexpected release tag ' + tag)
  if (site) {
    const pin = readFileSync(resolve(root, site, 'source.env'), 'utf8').match(/^SOURCE_REV=([a-f0-9]{40})$/m)?.[1]
    assert.ok(pin, site + ' missing revision')
    const { sha } = await json(github + repo + '/commits/' + encodeURIComponent(tag))
    assert.equal(sha, pin, repo + ' release and source pin differ')
    if (site === 'request') {
      const build = await json('https://request.npora.live/build.json')
      assert.equal(build.sourceRevision, pin, 'Request site revision differs')
      assert.equal(build.version, version, 'Request site version differs')
    } else {
      const dist = process.env[site.toUpperCase() + '_DIST']
      assert.ok(dist, site + ' requires a pinned dist directory')
      const entry = readFileSync(resolve(dist, 'index.html'), 'utf8').match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1]
      assert.ok(entry, site + ' missing entry script')
      const origin = 'https://' + site + '.npora.live'
      const html = await (await get(origin + '/login')).text()
      assert.ok(html.includes(entry), origin + ' entry differs from the pinned build')
      const js = await get(origin + entry)
      assert.deepEqual(Buffer.from(await js.arrayBuffer()).equals(readFileSync(resolve(dist, '.' + entry))), true, site + ' entry bytes differ')
    }
  }
  if (repo === 'request' || repo === 'create-admin') {
    const pkg = await json('https://registry.npmjs.org/@npora%2f' + repo + '/latest')
    assert.equal(pkg.version, version, repo + ' npm latest differs from GitHub')
  }
  console.log(repo, version, 'verified')
  return version
}

const checks = [
  release('admin-template','vue'), release('admin-template-react','react'),
  release('create-admin'), release('request','request'),
  get('https://www.npora.live/changelog/').then(res => res.text()),
  ...['npora.live','www.npora.live','request.npora.live','vue.npora.live','react.npora.live'].map(async host => {
    const res = await get('https://' + host + '/')
    assert.equal(new URL(res.url).hostname, host === 'npora.live' ? 'www.npora.live' : host)
    await res.body?.cancel()
    console.log(host, 'HTTPS OK')
  })
]
const results = await Promise.allSettled(checks)
for (const [index, result] of results.entries()) {
  if (result.status === 'rejected') {
    console.error('Check', index + 1, result.reason.message)
    process.exitCode = 1
  }
}
if (!process.exitCode) {
  const [vue, react, cli, request, changelog] = results.map(item => item.value)
  assert.equal(vue, react, 'Template versions differ')
  assert.equal(cli, vue, 'Generator and template versions differ')
  for (const version of [cli, request]) assert.ok(changelog.includes('<dt>' + version + '</dt>'), 'Changelog missing ' + version)
}
