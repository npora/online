import { test, expect } from '@playwright/test'

for (const route of ['/docs/', '/api/', '/features/']) {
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
