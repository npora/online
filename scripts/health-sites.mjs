import { setTimeout as delay } from 'node:timers/promises'

const login = /<script[^>]+src="\/assets\/[^"]+\.js"/i
const targets = [
  ['www.npora.live/', /<title>[^<]*Npora/i],
  ['request.npora.live/', /id="playground"/i],
  ['request.npora.live/api/health'],
  ['vue.npora.live/login', login],
  ['react.npora.live/login', login],
  ['vue.npora.live/api/health'],
  ['react.npora.live/api/health'],
]

async function probe(path, marker, request) {
  const response = await request('https://' + path, {
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  })
  if (response.status !== 200) return 'HTTP ' + response.status
  const type = response.headers.get('content-type') || ''
  if (marker) {
    return /^text\/html\b/i.test(type) && marker.test(await response.text()) ? null : '页面内容异常'
  }
  if (!/^application\/json\b/i.test(type)) return 'API 响应格式异常'
  if (path === 'request.npora.live/api/health') {
    return (await response.json()).ready === true ? null : 'Request 状态服务未就绪'
  }
  return (await response.json()).data?.database === 'connected' ? null : 'D1 未就绪'
}

export function checkSites(request = fetch, retryDelay = 2000) {
  return Promise.all(targets.map(async ([path, marker]) => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const error = await probe(path, marker, request).catch(() => '网络、超时或响应解析异常')
      if (!error || attempt === 2) return { path, error, attempt }
      await delay(retryDelay)
    }
  }))
}

export function expiryDays(date, now = new Date()) {
  const end = new Date(date + 'T00:00:00Z')
  if (!Number.isFinite(end.getTime()) || end.toISOString().slice(0, 10) !== date) {
    throw new Error('凭据到期日必须是有效的 YYYY-MM-DD 日期')
  }
  return Math.ceil((end - now) / 86400000)
}

if (import.meta.main) {
  if (process.argv.includes('--expiry')) {
    const field = process.argv.includes('--deploy') ? 'CF_DEPLOY_EXPIRES_ON' : 'CF_ANALYTICS_EXPIRES_ON'
    const date = process.env[field] || '2027-03-16'
    const days = expiryDays(date)
    console.log(field, '凭据登记到期日 (UTC)', date)
    if (days <= 14) throw new Error('凭据已到或接近到期日，请轮换后更新 ' + field)
  } else {
    for (const { path, error, attempt } of await checkSites()) {
      console.log(path, error || 'OK', '尝试次数', attempt)
      if (error) process.exitCode = 1
    }
  }
}
