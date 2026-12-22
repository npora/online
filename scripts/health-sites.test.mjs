import assert from 'node:assert/strict'
import test from 'node:test'
import { checkSites, expiryDays } from './health-sites.mjs'

test('七个公开端点只读，瞬时异常只重试一次', async () => {
  const seen = new Set()
  const results = await checkSites(async (url, options) => {
    assert.equal(options.redirect, 'manual')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.headers, undefined)
    assert.ok(options.signal instanceof AbortSignal)
    if (!seen.has(url)) {
      seen.add(url)
      throw new Error('timeout')
    }
    if (url.endsWith('request.npora.live/api/health')) return Response.json({ready:true})
    if (url.endsWith('/health')) return Response.json({ data: { database: 'connected' } })
    const body = url.endsWith('/login') ? '<script src="/assets/index-abc.js">' :
      url.includes('request.') ? '<section id="playground">' : '<title>Npora</title>'
    return new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }, 0)
  assert.equal(seen.size, 7)
  assert.ok(results.every(item => !item.error && item.attempt === 2))
})

test('持续失败时汇总全部结果，不记录响应体', async () => {
  const results = await checkSites(async url => {
    if (url.includes('www.')) return new Response(null, { status: 302 })
    if (url.endsWith('request.npora.live/api/health')) return Response.json({ready:false})
    if (url.includes('request.')) return new Response(null, { status: 503 })
    if (url.endsWith('/login')) return new Response('private text', { headers: { 'Content-Type': 'text/html' } })
    if (url.includes('vue.')) return Response.json({ data: { database: 'offline' } })
    return new Response('private text', { headers: { 'Content-Type': 'application/json' } })
  }, 0)
  assert.deepEqual(results.map(item => item.error), [
    'HTTP 302', 'HTTP 503', 'Request 状态服务未就绪', '页面内容异常', '页面内容异常', 'D1 未就绪', '网络、超时或响应解析异常',
  ])
  assert.ok(results.every(item => item.attempt === 2))
})

test('按 UTC 日期计算提前 14 天及过期边界，拒绝无效日期', () => {
  const now = new Date('2027-03-02T01:17:00Z')
  assert.equal(expiryDays('2027-03-17', now), 15)
  assert.equal(expiryDays('2027-03-16', now), 14)
  assert.equal(expiryDays('2027-03-01', now), -1)
  assert.throws(() => expiryDays('2027-02-29', now))
  assert.throws(() => expiryDays('bad', now))
})
