// Offline by default. --local PORT checks anonymous denials only on a disposable local instance.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../api-examples')
const read = file => readFileSync(resolve(root, file), 'utf8')
const doc = JSON.parse(read('openapi.json'))
assert.equal(doc.openapi, '3.1.0')
assert.equal(doc.servers[0].url, '/api')
assert.deepEqual(doc.security, [{bearerAuth:[]}])
assert.equal(doc.components.securitySchemes.bearerAuth.scheme, 'bearer')
function checkRefs(node) {
  if (!node || typeof node !== 'object') return
  if (node.$ref) {
    assert.ok(node.$ref.startsWith('#/components/'))
    assert.ok(node.$ref.slice(2).split('/').reduce((v,k) => v?.[k], doc), node.$ref)
  }
  for (const child of Object.values(node)) checkRefs(child)
}
checkRefs(doc)
const normalize = key => key.replaceAll(/\{\w+\}|:\w+/g, '{}')
const operations = new Set()
const ids = new Set()
const probes = []
for (const [path, methods] of Object.entries(doc.paths)) {
  for (const [method, operation] of Object.entries(methods)) {
    const key = method.toUpperCase() + ' ' + path
    assert.ok(operation.operationId && !ids.has(operation.operationId), key)
    ids.add(operation.operationId)
    operations.add(normalize(key))
    const params = operation.parameters.filter(p => p.in === 'path')
    assert.deepEqual(params.map(p => p.name), [...path.matchAll(/\{(\w+)\}/g)].map(m => m[1]), key)
    assert.ok(params.every(p => p.required), key)
    const isPublic = ['POST /auth/login', 'POST /auth/password/reset'].includes(key)
    assert.deepEqual(operation.security, isPublic ? [] : undefined, key)
    const needsBody = ['post','put'].includes(method) && path !== '/auth/logout'
    assert.equal(Boolean(operation.requestBody?.content['application/json']), needsBody, key)
    const envelope = operation.responses['200'].content['application/json'].schema.oneOf[0]
    assert.equal(envelope.properties.code.const, 0, key)
    assert.ok(envelope.properties.data && operation.responses.default, key)
    if (!isPublic && path !== '/auth/logout') probes.push([method, path])
  }
}
assert.equal(operations.size, 52)
const go = readdirSync(resolve(root, 'go/cmd/server')).filter(name => name.endsWith('.go') && !name.endsWith('_test.go'))
  .map(file => read('go/cmd/server/' + file)).join('\n')
const registered = new Set([...go.matchAll(/"((?:GET|PUT|POST|DELETE) \/(?:auth|system)\/[^"]+)"/g)].map(m => normalize(m[1])))
assert.deepEqual(registered, operations, 'Go method/path declarations differ from OpenAPI')

// Node dispatch uses several dynamic regexes. Compare its documented operation inventory,
// then test actual protected routes with --local rather than treating comments as runtime proof.
const documented = new Set()
for (const row of read('node/README.md').split('\n').filter(line => line.startsWith('|') && line.includes(' /'))) {
  let methods = []
  for (const [, verb, path] of row.matchAll(/\x60(?:([A-Z/]+) )?(\/[^\x60]+)\x60/g)) {
    if (verb) methods = verb.split('/')
    if (path.startsWith('/auth/') || path.startsWith('/system/')) {
      for (const method of methods) documented.add(normalize(method + ' ' + path))
    }
  }
}
assert.deepEqual(documented, operations, 'Node README method/path inventory differs from OpenAPI')
console.log(operations.size, 'operations match Go declarations and Node README. DTO behavior requires integration tests.')
if (process.argv.length > 2) {
  const port = Number(process.argv[3])
  assert.ok(process.argv.length === 4 && process.argv[2] === '--local' && Number.isInteger(port) && port > 1023 && port <= 65535)
  for (const [method, template] of probes) {
    const path = template.replace('{sessionId}', '0'.repeat(32)).replace('{code}', 'example').replaceAll(/\{\w+\}/g, '1')
    const response = await fetch('http://127.0.0.1:' + port + '/api' + path, {
      method: method.toUpperCase(), redirect:'error', signal:AbortSignal.timeout(5000)
    })
    assert.equal(response.status, 401, method + ' ' + template + ' returned ' + response.status)
    const body = await response.json()
    assert.ok(body.code != null && body.code !== 0 && typeof body.message === 'string', template)
  }
  console.log(probes.length, 'protected routes rejected anonymous requests on port', port)
}
