// Run from online-npora after installing request/website dev dependencies.
// Default to isolated SQLite and local builds. --live only signs in and reads pages.
import { resolve, sep } from 'node:path'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const live = process.argv.includes('--live')
const { chromium } = createRequire(new URL('../request/website/package.json', import.meta.url))('@playwright/test')
const sites = ['vue','react'].filter(site => !process.argv.includes('--site') || process.argv[process.argv.indexOf('--site')+1] === site)
assert.ok(sites.length)
const browser = await chromium.launch({ channel: 'chrome' })
const pages = ['dashboard','profile','system/user','system/department','system/role','system/menu','system/dict','system/audit-log']
try {
  for (const site of sites) {
    const origin = live ? 'https://' + site + '.npora.live' : 'https://demo.test'
    const context = await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:900}})
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    const cleanup = []
    let password = '123456'
    if (!live) {
      const helpers = await import('../api/cloudflare/tests/helpers/service.mjs')
      const fixture = await helpers.service({ after: fn => cleanup.push(fn) })
      const { default: worker } = await import('../api/cloudflare/src/index.mjs')
      password = helpers.password
      const root = resolve(import.meta.dirname, '../../admin-template' + (site === 'react' ? '-react' : ''), 'dist')
      assert.ok(existsSync(resolve(root, 'index.html')))
      await page.route('**/*', async route => {
        const req = route.request()
        const url = new URL(req.url())
        if (url.origin !== origin) return route.abort()
        if (url.pathname.startsWith('/api/')) {
          const headers = new Headers(await req.allHeaders())
          headers.delete('origin')
          headers.set('CF-Connecting-IP', '192.0.2.42')
          const res = await worker.fetch(new Request('https://api.internal'+url.pathname.slice(4)+url.search, {
            method:req.method(), headers, body:req.postDataBuffer() ?? undefined
          }), fixture.env)
          return route.fulfill({status:res.status, headers:Object.fromEntries(res.headers), body:Buffer.from(await res.arrayBuffer())})
        }
        const file = resolve(root, '.' + url.pathname)
        if (req.resourceType() === 'document') return route.fulfill({path:resolve(root,'index.html')})
        if (!file.startsWith(root+sep) || !existsSync(file)) return route.fulfill({status:404})
        return route.fulfill({path:file})
      })
    }
    page.on('pageerror', e => errors.push(e.name))
    page.on('response', r => {
      const path = new URL(r.url()).pathname
      if (path.startsWith('/api/') || r.status() >= 400) {
        console.log(site, path, r.status(), r.headers()['retry-after'] ?? '')
        if (r.status() >= 400) errors.push(path)
      }
    })
    try {
      await page.goto(origin + '/forgot-password')
      await page.locator('input[autocomplete="one-time-code"]').waitFor()
      await page.goto(origin + (live ? '/login' : '/dashboard?resume=1#check'))
      await page.locator('input[autocomplete=username],input[type=text]').first().fill('admin')
      await page.locator('input[type=password]').first().fill(password)
      assert.equal(new URL(page.url()).origin,origin)
      await page.locator('button[type=submit]').click()
      await page.waitForURL(url => url.pathname === '/dashboard')
      if (!live) {
        assert.equal(page.url(), origin + '/dashboard?resume=1#check')
        const button = name => page.getByRole('button',{name,exact:true}).first()
        // The login notification can cover toolbar buttons until it closes.
        const notice = page.getByText('登录成功', {exact:true}).first()
        await notice.waitFor({state:'visible'})
        await notice.waitFor({state:'hidden'})
        await button('切换深色模式').click()
        await button('切换浅色模式').click()
        await button('锁定屏幕').click()
        const pin = 'local-check'
        await page.locator('input[type=password]:visible').first().fill(pin)
        await page.keyboard.press('Enter')
        const field = page.locator('dialog[open] input[type=password]')
        await field.waitFor()
        await page.reload()
        await field.fill(pin)
        await field.press('Enter')
        await field.waitFor({state:'hidden'})
        await button('用户菜单').click()
        const ready = page.waitForResponse(res => new URL(res.url()).pathname === '/api/auth/session')
        await page.getByText('刷新权限',{exact:true}).first().click()
        assert.equal((await ready).status(),200)
      }
      await page.getByRole('button',{name:'搜索菜单'}).first().click()
      const dialog = page.getByRole('dialog').last()
      await dialog.getByText('用户管理',{exact:true}).first().waitFor()
      await dialog.locator('input').first().fill('部门管理')
      await dialog.locator('input').first().press('Enter')
      await page.waitForURL('**/system/department')
      if (!live) {
        const tab = page.locator('.workspace__tab, .app-tabs__item').filter({hasText:'部门管理'}).first()
        await tab.click({button:'right'})
        await page.getByRole('menuitem',{name:'关闭当前',exact:true}).first().click()
        await page.waitForURL(url => url.pathname === '/dashboard')
      }
      await page.goto(origin+'/dashboard')
      await page.getByRole('button',{name:'应用设置'}).first().click()
      await page.getByText('恢复默认',{exact:false}).first().waitFor()
      await page.keyboard.press('Escape')
      for (const path of pages) {
        if (path !== 'dashboard') await page.goto(origin + '/' + path)
        await page.getByRole('button',{name:'搜索菜单'}).first().waitFor()
        await page.waitForLoadState('networkidle')
        assert.equal(new URL(page.url()).pathname,'/'+path)
        assert.equal(await page.locator('input[autocomplete=username]:visible').count(),0)
        const text = await page.locator('body').innerText()
        assert.doesNotMatch(text,/页面不存在|无权访问|无权限访问|请求失败|Internal Server Error/)
        console.log(site,path,await page.title(),text.length)
      }
      await page.setViewportSize({width:390,height:844})
      await page.goto(origin+'/dashboard')
      await page.getByRole('button',{name:'搜索菜单'}).first().waitFor()
      await page.waitForLoadState('networkidle')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1), true)
      if (!live) {
        await page.getByRole('button',{name:'用户菜单'}).first().click()
        await page.getByText('退出登录',{exact:true}).first().click()
        await page.getByRole('button',{name:'退出登录',exact:true}).last().click()
        await page.waitForURL(url => url.pathname === '/login')
      }
      await page.goto(origin+'/404')
      await page.getByText('404',{exact:true}).first().waitFor()
      assert.deepEqual(errors,[])
    } catch (e) {
      console.error(site, e.message.slice(0,260), new URL(page.url()).pathname, errors)
      if (!live) console.error((await page.locator('body').innerText()).slice(-360))
      process.exitCode = 1
    } finally { await context.close(); cleanup.forEach(fn => fn()) }
  }
} finally { await browser.close() }
