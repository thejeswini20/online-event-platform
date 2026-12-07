import assert from 'node:assert/strict'
import test from 'node:test'
import { readApiResponse } from './api-response.ts'

test('reports an empty gateway response with its HTTP status',async()=>{
  const response=new Response(null,{status:502,statusText:'Bad Gateway'})
  await assert.rejects(readApiResponse(response),/API request failed \(502 Bad Gateway\)/)
})

test('reports malformed successful responses without exposing a JSON parser error',async()=>{
  const response=new Response('<html>upstream error</html>',{status:200})
  await assert.rejects(readApiResponse(response),/API returned an invalid JSON response/)
})
