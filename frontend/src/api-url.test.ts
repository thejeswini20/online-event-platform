import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveApiUrl } from './api-url.js'

test('uses relative API paths for local Vite proxy requests',()=>{
  assert.equal(resolveApiUrl('/api/categories','',false),'/api/categories')
})

test('joins API paths to the configured backend origin',()=>{
  assert.equal(resolveApiUrl('/api/events?limit=1','https://api.example.com/',true),'https://api.example.com/api/events?limit=1')
})

test('requires a backend URL for production builds',()=>{
  assert.throws(()=>resolveApiUrl('/api/auth/login','',true),/VITE_API_URL/)
})

test('rejects localhost and insecure production backend URLs',()=>{
  assert.throws(()=>resolveApiUrl('/api/events','http://localhost:3001',true),/HTTPS backend URL/)
  assert.throws(()=>resolveApiUrl('/api/events','http://api.example.com',true),/HTTPS backend URL/)
})

test('rejects backend URLs with a path or non-API paths',()=>{
  assert.throws(()=>resolveApiUrl('/api/events','https://api.example.com/api',true),/backend origin/)
  assert.throws(()=>resolveApiUrl('/events','https://api.example.com',true),/API requests must use/)
})
