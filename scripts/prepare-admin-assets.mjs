import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Vue outputs assets/js and assets/css. React writes directly to assets.
// Never restore old HTML, public files, service workers, source maps or gzip sidecars.
const hashed = /^(?:(js|css)\/)?[a-zA-Z0-9_][\w-]*-[\w-]{8}\.(js|css)$/
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function isChunk(name) {
  const match = hashed.exec(name)
  return match && (!match[1] || match[1] === match[2])
}

function snapshot(dist) {
  const assets = join(dist, 'assets')
  if (!lstatSync(dist).isDirectory() || !lstatSync(assets).isDirectory()) throw new Error('Invalid asset directory')
  const files = []
  for (const name of readdirSync(assets, { recursive: true })) {
    if (!isChunk(name)) continue
    const file = join(assets, name)
    if (!lstatSync(file).isFile() || lstatSync(dirname(file)).isSymbolicLink()) continue
    const data = readFileSync(file)
    files.push({ name, sha256: digest(data), content: data.toString('base64') })
  }
  if (!files.length) throw new Error('No hashed Vite chunks. Check candidate output paths.')
  return { build: digest(readFileSync(join(dist, 'sw.js'))), files }
}

function previousRelease(site, builds, deploy, readLive) {
  const file = join(builds, site + '-published-assets.json')
  const cached = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
  if (!deploy && cached) return cached
  // Match the live worker after rollbacks, on another machine, or on first upgrade.
  // Never download JavaScript to redistribute from the network.
  let build
  try {
    build = digest(readLive(site))
  } catch (error) {
    if (deploy) throw error
    console.warn('Offline dry-run. No previous release verified.')
    return null
  }
  if (cached?.build === build) return cached
  for (const entry of readdirSync(builds, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(site + '.')) continue
    const dist = join(builds, entry.name, 'dist')
    const worker = join(dist, 'sw.js')
    if (existsSync(worker) && digest(readFileSync(worker)) === build) return snapshot(dist)
  }
  const message = 'Missing matching ' + site + ' release. Restore the published assets cache or the original checkout in .build.'
  if (deploy) throw new Error(message)
  console.warn(message)
  return null
}

function readWorker(site) {
  return execFileSync('curl', ['-fsS', '--max-time', '15', '-H', 'Cache-Control: no-cache',
    'https://' + site + '.npora.live/sw.js'], { maxBuffer: 65536 })
}

export function prepare({ site, dist, stage, deploy, skip = false, readLive = readWorker }) {
  if (!['vue', 'react'].includes(site)) throw new Error('Unknown admin site')
  const upload = join(stage, 'upload')
  cpSync(dist, upload, { recursive: true, filter(source) {
    if (lstatSync(source).isSymbolicLink()) throw new Error('Symlink in candidate output')
    return true
  } })
  // Keep only pristine candidate chunks for the next deployment, never the merged tree.
  const current = snapshot(upload)
  writeFileSync(join(stage, 'next.json'), JSON.stringify(current), { flag: 'wx', mode: 0o600 })
  if (skip) console.warn('Previous release retention explicitly disabled for this run.')
  const last = skip ? null : previousRelease(site, dirname(stage), deploy, readLive)
  let retained = 0
  for (const { name, content, sha256 } of last?.files ?? []) {
    const data = Buffer.from(content, 'base64')
    if (!isChunk(name) || digest(data) !== sha256) throw new Error('Invalid published asset')
    const file = join(upload, 'assets', name)
    if (existsSync(file)) {
      if (!data.equals(readFileSync(file))) throw new Error('Different content at ' + name)
      continue
    }
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, data, { flag: 'wx' })
    retained++
  }
  console.log(site + ': ' + current.files.length + ' current chunks, ' + retained + ' previous chunks retained')
  return retained
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [site, dist, stage, mode] = process.argv.slice(2)
  prepare({ site, dist, stage, deploy: mode === '--deploy', skip: process.env.NPORA_SKIP_PREVIOUS_ASSETS === '1' })
}
