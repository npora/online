import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transform } from 'esbuild'
import { generate } from '../tools.js'
test('translates only supported Axios options', async () => {
  const result = generate('axios',{url:'/hello',params:{locale:'zh'},method:'POST',data:{a:1}})
  assert.match(result,/api.post/)
  assert.match(result,/"query"/)
  assert.match(result,/"json"/)
  await transform(result,{loader:'ts'})
  for (const value of [{headers:{}},{withCredentials:false},{data:{a:1}},{timeout:0},{params:{array:[]}}]) {
    assert.throws(()=>generate('axios',{url:'/hello',...value}))
  }
})
test('OpenAPI output is parseable with quoted paths',async () => {
  const result = generate('openapi',{openapi:'3.1.0',paths:{'/a"b':{get:{}}}})
  assert.ok(result.includes('(api.get<'))
  assert.ok(result.includes('>).bind(api, '))
  await transform(result,{loader:'ts'})
  assert.throws(()=>generate('openapi',{paths:{}}))
})
test('timings use nearest rank and count HTTP status',()=>{
  const result = generate('timing',[{ms:40,status:429},{ms:50,status:200}],true)
  assert.match(result,/P95 = 50 ms/)
  assert.match(result,/遵循 Retry-After/)
  assert.throws(()=>generate('timing',[]))
})
