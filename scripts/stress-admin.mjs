// All browser traffic stays on the loopback preview. No cloud credentials needed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { preview } from './preview-admin.mjs'
const { chromium } = createRequire(new URL('../request/website/package.json', import.meta.url))(
  '@playwright/test',
)
const seconds = Number(process.argv[2] ?? 30)
assert.ok(
  Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= 28800,
  'duration: 1 to 28800 seconds',
)
for (const [repo, file] of [
  ['admin-template', 'tests/integration/large-admin.test.mjs'],
  ['admin-template-react', 'tests/large-workspace.test.mjs'],
]) {
  const result = spawnSync(process.execPath, ['--test', file], {
    cwd: resolve(import.meta.dirname, '../..', repo),
    stdio: 'inherit',
    env: { ...process.env, VITE_PAGE_CACHE_LIMIT: '10' },
  })
  assert.equal(result.status, 0, repo)
}

function seed(sqlite) {
  // The fixture already has three users. Disable login on all additional rows.
  sqlite.exec(`WITH RECURSIVE seq(i) AS (
    SELECT 4 UNION ALL SELECT i+1 FROM seq WHERE i<10000)
    INSERT INTO sys_user(id,department_id,username,password_hash,display_name,status)
    SELECT i,2,'stress_'||i,'disabled','Stress '||i,0 FROM seq`)
}

async function soak(browser, site, candidate) {
  const server = await preview(site, candidate, 0, seed)
  const origin = 'http://127.0.0.1:' + server.address().port
  const context = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block' })
  try {
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const failures = []
    page.on('pageerror', (e) => failures.push(e.name))
    page.on('response', (r) => {
      if (r.status() >= 400) failures.push([new URL(r.url()).pathname, r.status()])
    })
    await page.goto(origin + '/login')
    await page.locator('input[autocomplete=username]').first().fill('admin')
    await page.locator('input[type=password]').first().fill('123456')
    await page.getByText('记住我', { exact: true }).first().click()
    await page.locator('button[type=submit]').click()
    await page.waitForURL('**/dashboard')
    const cdp = await context.newCDPSession(page)
    const started = performance.now()
    let cycles = 0,
      nextSample = 0
    do {
      for (const [name, path] of [
        ['用户管理', 'system/user'],
        ['部门管理', 'system/department'],
        ['首页', 'dashboard'],
      ]) {
        await page.getByRole('button', { name: '搜索菜单' }).first().click()
        const dialog = page.getByRole('dialog').last()
        const input = dialog.locator('input').first()
        await input.fill(name)
        await dialog.getByText(name, { exact: true }).first().waitFor()
        await input.press('Enter')
        await page.waitForURL(origin + '/' + path)
        await dialog.waitFor({ state: 'hidden' })
        if (path === 'system/user') {
          await page
            .getByText(/^stress_\d+$/)
            .first()
            .waitFor()
          if (!cycles) {
            const res = await context.request.post(origin + '/api/auth/login', {
              data: { username: 'admin', password: '123456' },
            })
            const { data } = await res.json()
            for (const index of [1, 50, 100]) {
              const r = await context.request.get(
                origin + '/api/system/users?page=' + index + '&pageSize=100',
                { headers: { Authorization: 'Bearer ' + data.accessToken } },
              )
              const { data: rows } = await r.json()
              assert.equal(rows.total, 10000)
              assert.equal(rows.list.length, 100)
            }
          }
        }
        assert.deepEqual(failures, [])
      }
      cycles++
      if (performance.now() >= nextSample) {
        const { usedSize } = await cdp.send('Runtime.getHeapUsage')
        console.log(
          site,
          cycles,
          'cycles',
          Math.round(usedSize / 1048576),
          'MiB JS heap',
          await page.locator('*').count(),
          'DOM nodes',
        )
        nextSample = performance.now() + 60000
      }
      if (seconds > 300) await sleep(5000)
    } while (performance.now() - started < seconds * 1000)
    console.log(
      site,
      cycles * 3,
      'browser switches, 10000 rows,',
      Math.round((performance.now() - started) / 1000),
      'seconds',
    )
  } finally {
    await context.close()
    server.close()
  }
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const results = await Promise.allSettled([
    soak(browser, 'vue', process.argv[3]),
    soak(browser, 'react', process.argv[4]),
  ])
  for (const result of results)
    if (result.status === 'rejected') {
      console.error(result.reason)
      process.exitCode = 1
    }
} finally {
  await browser.close()
}
