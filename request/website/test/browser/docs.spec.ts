import { test, expect } from '@playwright/test'

for (const route of ['/docs/', '/api/', '/features/', '/migration/axios/', '/streaming/', '/migration/v2/', '/tools/']) {
  test(`${route} language selection works without reload loops`, async ({ page }) => {
    let documentNavigations = 0
    page.on('request', request => {
      if (request.isNavigationRequest() && new URL(request.url()).pathname.endsWith(route)) documentNavigations++
    })

    await page.goto('/zh-cn' + route)
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(page.getByRole('link', { name: '首页', exact: true })).toBeVisible()
    await page.locator('#docs-language').selectOption('en')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('link', { name: 'Home', exact: true })).toBeVisible()
    await page.waitForTimeout(150)
    expect(documentNavigations).toBe(2)

    await page.locator('#docs-language').selectOption('zh-CN')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(page.getByRole('link', { name: '首页', exact: true })).toBeVisible()
    await expect(page).toHaveURL('/zh-cn' + route)
    expect(documentNavigations).toBe(3)
  })
}

test('filter configuration sections in Chinese and reset', async ({ page }) => {
  await page.goto('/zh-cn/docs/')
  const field = page.getByRole('searchbox')
  await field.fill('maxFormDataDepth')
  await expect(page.locator('#body')).toBeVisible()
  await field.fill('nonexistent_option_123')
  await expect(page.locator('.docs-empty')).toBeVisible()
  await field.clear()
  await expect(page.locator('#core')).toBeVisible()
  await expect(page.locator('.docs-empty')).toBeHidden()
})

test('guide links preserve language, metadata and selected scenario', async ({ page }) => {
  await page.goto('/')
  await page.locator('#language').selectOption('zh-CN')
  await page.locator('.lab-links a[href="/zh-cn/migration/axios/"]').click()
  await expect(page.locator('h1')).toContainText('从 Axios 迁移')
  await expect(page.locator('#vue')).toContainText('onUnmounted')
  await expect(page.locator('#react')).toContainText('useEffect')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('.docs-actions a[href="/zh-cn/streaming/"]').click()
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://request.npora.live/zh-cn/streaming/')
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute('href', 'https://request.npora.live/streaming/')
  await expect(page.locator('h1')).toContainText('逐条读取')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('.docs-actions a[href$="?scenario=ndjson"]').click()
  await expect(page.locator('[data-scenario="ndjson"]')).toHaveAttribute('aria-pressed', 'true')
})

test('local tools generate code and explain throttling', async ({ page }) => {
  await page.goto('/zh-cn/tools/')
  await expect(page.locator('#output')).toContainText('createClient')
  await page.locator('#mode').selectOption('axios')
  await expect(page.locator('#output')).toContainText('api.post')
  await page.locator('#mode').selectOption('openapi')
  await expect(page.locator('#output')).toContainText('/users/{id}')
  await page.locator('#mode').selectOption('timing')
  await expect(page.locator('#output')).toContainText('遵循 Retry-After')
  await page.locator('#input').fill('{')
  await page.locator('#generate').click()
  await expect(page.locator('#output')).toContainText('检查 JSON')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('Worker distinguishes API requests, static reference and missing pages', async ({ request }) => {
  const bare = await request.get('/api', { maxRedirects: 0 })
  expect(bare.status()).toBe(404)
  expect(await bare.json()).toEqual({ error: 'Choose an /api/* endpoint' })
  const docs = await request.get('/api/index.html')
  expect(new URL(docs.url()).pathname).toBe('/api/')
  expect(docs.status()).toBe(200)
  expect(docs.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(docs.headers()['x-content-type-options']).toBe('nosniff')
  expect(await docs.text()).toContain('https://request.npora.live/api/')
  const unknown = await request.get('/api/missing')
  expect(unknown.status()).toBe(404)
  expect(await unknown.json()).toEqual({ error: 'Not found' })
  const missing = await request.get('/missing-doc/')
  expect(missing.status()).toBe(404)
  expect(await missing.text()).toContain('404')
})
