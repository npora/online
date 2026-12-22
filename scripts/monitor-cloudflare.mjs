// Read-only hourly analytics. No deployment bindings, database connection or Wrangler login.
import { pathToFileURL } from 'node:url'

const endpoint = 'https://api.cloudflare.com/client/v4/graphql'
const workers = ['npora-www', 'admin-demo', 'npora-online-react', 'npora-online-vue-api', 'npora-online-request', 'npora-request-demo-state']
const query = `query Monitor($account: string!, $start: string!, $end: string!, $day: Date!) {
  viewer {
    accounts(filter: {accountTag: $account}) {
      workersInvocationsAdaptive(limit: 1000, filter: {datetime_geq: $start, datetime_leq: $end}) {
        dimensions { scriptName }
        sum { requests errors }
      }
      d1AnalyticsAdaptiveGroups(limit: 2, filter: {date_geq: $day, date_leq: $day}) {
        dimensions { date }
        sum { rowsRead rowsWritten readQueries writeQueries }
      }
    }
  }
}`

function threshold(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(value || fallback)
  if (!(n > 0 && n <= max)) throw new Error('Invalid analytics threshold')
  return n
}

function count(value) {
  if (!Number.isFinite(value) || value < 0) throw new Error('Invalid analytics counter')
  return value
}

export async function monitor(env, request = fetch, now = Date.now()) {
  const { CF_ANALYTICS_TOKEN: token, CF_ACCOUNT_ID: account } = env
  if (!token || !account) return { skipped: true, lines: ['Skipped: missing analytics credentials'], alerts: [] }
  const errorLimit = threshold(env.WORKER_ERROR_PERCENT, 1, 100)
  const readLimit = threshold(env.D1_ROWS_READ_ALERT, 4000000)
  const writeLimit = threshold(env.D1_ROWS_WRITTEN_ALERT, 80000)
  const end = new Date(now).toISOString().slice(0, 19) + 'Z'
  const start = new Date(now - 3600000).toISOString().slice(0, 19) + 'Z'
  const day = end.slice(0, 10)
  const response = await request(endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20000), redirect: 'error',
    body: JSON.stringify({ query, variables: { account, start, end, day } })
  })
  if (!response.ok) throw new Error('Analytics HTTP ' + response.status)
  const payload = await response.json()
  const accounts = payload?.data?.viewer?.accounts
  if (payload?.errors?.length || accounts?.length !== 1) throw new Error('Analytics unavailable or access denied')
  const { workersInvocationsAdaptive: groups, d1AnalyticsAdaptiveGroups: d1 } = accounts[0]
  if (!Array.isArray(groups) || groups.length >= 1000 || !Array.isArray(d1) || d1.length > 1) {
    throw new Error('Incomplete analytics response')
  }
  const lines = [start + ' to ' + end]
  const alerts = []
  for (const name of workers) {
    const rows = groups.filter(row => row.dimensions.scriptName === name)
    const requests = rows.reduce((total, row) => total + count(row.sum.requests), 0)
    const errors = rows.reduce((total, row) => total + count(row.sum.errors), 0)
    if (errors > requests) throw new Error('Inconsistent Worker counters')
    if (!requests) {
      lines.push(name + ': no invocation data')
      continue
    }
    const rate = 100 * errors / requests
    lines.push(name + ': ' + errors + '/' + requests + ' errors (' + rate.toFixed(2) + '%)')
    if (rate >= errorLimit) alerts.push(name + ' reached the error threshold')
  }
  if (d1.length) {
    if (d1[0].dimensions.date !== day) throw new Error('Unexpected D1 reporting date')
    const { rowsRead, rowsWritten, readQueries, writeQueries } = d1[0].sum
    lines.push(day + ' UTC D1 account: rows read ' + count(rowsRead) + ', rows written ' + count(rowsWritten) +
      ', read queries ' + count(readQueries) + ', write queries ' + count(writeQueries))
    if (rowsRead >= readLimit) alerts.push('D1 rows read reached the threshold')
    if (rowsWritten >= writeLimit) alerts.push('D1 rows written reached the threshold')
  } else {
    lines.push(day + ' UTC D1: no SQL activity data')
  }
  return { skipped: false, lines, alerts }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { lines, alerts } = await monitor(process.env)
    for (const line of lines) console.log(line)
    for (const alert of alerts) console.error('::error::' + alert)
    if (alerts.length) process.exitCode = 1
  } catch {
    // Do not print GraphQL error details, which may contain account or database identifiers.
    console.error('::error::Cloudflare analytics unavailable. Check thresholds, connectivity and Account Analytics Read.')
    process.exitCode = 2
  }
}
