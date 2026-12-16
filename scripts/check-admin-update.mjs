// Run after building both templates with default settings. Only serves local dist files.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
const { chromium } = createRequire(new URL('../request/website/package.json', import.meta.url))('@playwright/test')
const browser = await chromium.launch({ channel: 'chrome' })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }

async function check(site) {
  const root = resolve(import.meta.dirname, '../../admin-template' + (site === 'vue' ? '' : '-react'), 'dist')
  let version = 1
  let missing = true
  let failed = 0
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    const file = resolve(root, '.' + (extname(path) ? path : '/index.html'))
    if (!file.startsWith(root + sep) || path.startsWith('/api/')) return res.writeHead(404).end()
    if (missing && /\/forgot-password-[^/]+\.js$/.test(path)) {
      failed++
      return res.writeHead(404).end()
    }
    try {
      const data = await readFile(file)
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
      res.end(path === '/sw.js' ? data + '\n// test ' + version : data)
    } catch { res.writeHead(404).end() }
  })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  const context = await browser.newContext({locale:'zh-CN'})
  const origin = 'http://127.0.0.1:' + server.address().port
  context.setDefaultTimeout(10000)
  async function login() {
    const page = await context.newPage()
    await page.goto(origin + '/login')
    await page.getByText('忘记密码？').waitFor()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    return page
  }
  try {
    const first = await login()
    assert.equal(failed, 0)
    await first.getByText('忘记密码？').click()
    await first.getByText('页面资源加载失败').waitFor()
    assert.ok(failed > 0)
    missing = false
    await Promise.all([first.waitForEvent('load'), first.getByRole('button', { name: '刷新网页' }).click()])
    if (site === 'vue') await first.getByText('忘记密码？').click()
    await first.waitForURL('**/forgot-password')
    await first.locator('input').first().waitFor()
    await first.close()
    const offline = await login()
    await context.setOffline(true)
    await offline.getByText('忘记密码？').click()
    await offline.getByText('当前网络已断开。请在恢复连接后刷新页面。').waitFor()
    await context.setOffline(false)
    await offline.close()
    const a = await login()
    const b = await login()
    await a.locator('input').first().fill('keep-my-input')
    // Keep one tab dirty while a second tab installs ten successive workers.
    for (let cycle = 1; cycle <= 10; cycle++) {
      await b.bringToFront()
      version++
      await b.evaluate(async () => (await navigator.serviceWorker.ready).update())
      await b.getByRole('button', { name: '刷新网页' }).waitFor()
      await Promise.all([b.waitForEvent('load'), b.getByRole('button', { name: '刷新网页' }).click()])
      await b.getByText('忘记密码？').waitFor()
      await a.bringToFront()
      await a.getByRole('button', { name: '刷新网页' }).waitFor()
      assert.equal(await a.locator('input').first().inputValue(), 'keep-my-input')
      assert.deepEqual(await a.evaluate(() => caches.keys()), [])
    }
    console.log(site, 'missing module, manual reload, 10 two-tab activations, retained input OK')
  } finally {
    await context.close()
    server.close()
  }
}
try {
  for (const site of ['vue', 'react']) await check(site)
} finally { await browser.close() }
