import test from 'node:test'
import assert from 'node:assert/strict'
import { monitor } from './monitor-cloudflare.mjs'

const env = { CF_ANALYTICS_TOKEN: 'fixture-token', CF_ACCOUNT_ID: 'fixture-account' }
const now = Date.parse('2026-12-16T00:05:00Z')
const worker = (requests, errors, scriptName = 'admin-demo') => ({ dimensions:{scriptName}, sum:{ requests, errors } })
const db = (rowsRead, rowsWritten) => ({ dimensions:{date:'2026-12-16'}, sum:{rowsRead, rowsWritten, readQueries:4, writeQueries:2} })
const fixture = (groups, d1) => async () => Response.json({data:{viewer:{accounts:[{
  workersInvocationsAdaptive:groups, d1AnalyticsAdaptiveGroups:d1
}]}}})

test('missing credentials skip before any network call', async () => {
  assert.equal((await monitor({}, assert.fail)).skipped, true)
  assert.equal((await monitor({ CF_ACCOUNT_ID:'test' }, assert.fail)).skipped, true)
})
test('requests read-only analytics and does not expose identifiers', async () => {
  const result = await monitor(env, async (url, options) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/graphql')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer fixture-token')
    const { query, variables } = JSON.parse(options.body)
    assert.match(query, /^query Monitor/)
    assert.deepEqual(variables, {account:env.CF_ACCOUNT_ID, start:'2026-12-15T23:05:00Z', end:'2026-12-16T00:05:00Z', day:'2026-12-16'})
    return fixture([worker(1000, 1), worker(1,1,'other-script')], [db(40,12)])()
  }, now)
  assert.deepEqual(result.alerts, [])
  assert.doesNotMatch(JSON.stringify(result), /fixture-|other-script/)
})
test('combines counters per worker and flags exact limits', async () => {
  const mock = fixture([worker(1,1),worker(99,0)], [db(4000000,80000)])
  const result = await monitor(env, mock, now)
  assert.equal(result.alerts.length, 3)
  assert.match(result.lines.join(' '), /1\.00%/)
  assert.deepEqual((await monitor({...env, WORKER_ERROR_PERCENT:'2', D1_ROWS_READ_ALERT:'5000000', D1_ROWS_WRITTEN_ALERT:'99000'}, mock, now)).alerts, [])
})
test('Request Worker errors are monitored separately from demo state', async () => {
  const result = await monitor(env, fixture([worker(1,1,'npora-online-request'), worker(1000,0,'npora-request-demo-state')], []), now)
  assert.equal(result.alerts.length, 1)
  assert.match(result.alerts[0], /npora-online-request/)
})
test('no data is not a successful zero error measurement', async () => {
  const result = await monitor(env, fixture([], []), now)
  assert.match(result.lines.join(' '), /no invocation data/)
  assert.match(result.lines.join(' '), /no SQL activity data/)
})
test('rejects access failures, partial results and invalid counters', async () => {
  await assert.rejects(monitor(env, async () => new Response(null, {status:403})), /403/)
  await assert.rejects(monitor(env, async () => Response.json({errors:[{}]})), /access denied/)
  await assert.rejects(monitor(env, fixture(new Array(1000).fill(worker(0,0)), [])), /Incomplete/)
  await assert.rejects(monitor(env, fixture([worker(1,2)], [])), /Inconsistent/)
  await assert.rejects(monitor(env, fixture([], [db(null,0)]), now), /counter/)
  await assert.rejects(monitor({...env, WORKER_ERROR_PERCENT:'-1'}, assert.fail), /threshold/)
})
