const methods = ['get','post','put','patch','delete','head','options']
const examples = {
  config: { baseURL: '/api', timeout: 5000 },
  axios: { method: 'post', url: '/users', params: { page: 1 }, data: { name: 'Ada' } },
  openapi: { openapi: '3.0.3', paths: { '/users/{id}': { get: {} } } },
  timing: [{ status: 200, ms: 80 }, { status: 429, ms: 205 }]
}

export function generate(mode, value, zh = false) {
  const check = valid => {
    if (!valid) throw Error(zh ? '输入格式或选项不支持，请对照示例。' : 'Unsupported input or option. Check the example.')
  }
  const object = x => x && !Array.isArray(x) && typeof x === 'object'
  const json = x => JSON.stringify(x, null, 2)
  if (mode === 'timing') {
    check(Array.isArray(value) && value.length)
    const times = value.map(({ status, ms }) => {
      check(Number.isFinite(ms) && ms >= 0 && Number.isInteger(status) && (status === 0 || (status >= 100 && status <= 599)))
      return ms
    }).sort((a,b) => a-b)
    const percentile = p => times[Math.ceil(p * times.length) - 1]
    const tips = {
      0: ['Check network or timing visibility', '检查网络或跨域计时权限'],
      401: ['Check the session', '检查会话'],
      403: ['Check permissions', '核对权限'],
      429: ['Respect Retry-After', '遵循 Retry-After'],
      500: ['Check server logs', '检查服务日志']
    }
    const result = ['n = ' + times.length, 'P50 = ' + percentile(.5) + ' ms', 'P95 = ' + percentile(.95) + ' ms']
    const counts = new Map()
    for (const { status } of value) counts.set(status, (counts.get(status) || 0) + 1)
    for (const [status, count] of counts) {
      const tip = tips[status >= 500 ? 500 : status]?.[Number(zh)]
      result.push(status + ' × ' + count + (tip ? ' · ' + tip : ''))
    }
    return result.join('\n')
  }
  check(object(value))
  if (mode === 'openapi') {
    check(/^3\./.test(value.openapi) && object(value.paths))
    const calls = []
    for (const [path, item] of Object.entries(value.paths)) {
      check(path.startsWith('/') && object(item) && !item.$ref)
      for (const method of methods) {
        if (object(item[method])) calls.push('(api.' + method + '<' + json(path) + '>).bind(api, ' + json(path) + ')')
      }
    }
    check(calls.length > 0)
    return "import { createOpenAPIClient } from '@npora/request/openapi'\nimport type { paths } from './api-types.js'\nconst api = createOpenAPIClient<paths>({ baseURL: '/api' })\nexport const operations = [\n  " + calls.join(',\n  ') + '\n] as const'
  }
  const { baseURL, timeout, params, data, url, method = 'get', withCredentials } = value
  const allowed = ['baseURL','timeout']
  if (mode === 'axios') allowed.push('params','data','url','method','withCredentials')
  check(Object.keys(value).every(k => allowed.includes(k)))
  check(mode === 'config' || mode === 'axios')
  check(baseURL === undefined || typeof baseURL === 'string')
  check(timeout === undefined || (Number.isSafeInteger(timeout) && timeout > 0))
  let code = "import { createClient } from '@npora/request'\nconst api = createClient(" + json({ baseURL, timeout }) + ")"
  if (mode === 'config') return code
  const verb = String(method).toLowerCase()
  check(typeof method === 'string' && methods.includes(verb) && typeof url === 'string' && url)
  check(params === undefined || (object(params) && Object.values(params).every(v => ['string','number','boolean'].includes(typeof v))))
  check(withCredentials === undefined || withCredentials === true)
  check(data === undefined || (!['get','head'].includes(verb) && (object(data) || Array.isArray(data))))
  const options = { query: params, json: data, fetchOptions: withCredentials ? { credentials: 'include' } : undefined }
  check(!json(options).includes('"__proto__":'))
  return code + '\nconst result = await api.' + verb + '(' + json(url) + ', ' + json(options) + ')'
}

if (typeof document !== 'undefined') {
  const mode = document.querySelector('#mode')
  const input = document.querySelector('#input')
  const output = document.querySelector('#output')
  const zh = document.documentElement.lang === 'zh-CN'
  function update() {
    try {
      if (input.value.length > 100000) throw Error()
      output.textContent = generate(mode.value, JSON.parse(input.value), zh)
    } catch (error) {
      output.textContent = (error instanceof SyntaxError || error instanceof TypeError || !error.message)
        ? (zh ? '检查 JSON 格式，限 100000 字符。' : 'Check JSON format. Limit 100000 characters.') : error.message
    }
  }
  mode.onchange = () => {
    input.value = JSON.stringify(examples[mode.value], null, 2)
    update()
  }
  document.querySelector('#generate').onclick = update
  mode.onchange()
}
