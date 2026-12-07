import assert from 'node:assert/strict'
import test from 'node:test'
import { isoToLocalDateTime, localDateTimeToIso } from './date-time.js'

test('converts organizer-local times to UTC and back',()=>{
  const iso=localDateTimeToIso('2026-06-15T10:30','America/Los_Angeles')
  assert.equal(iso,'2026-06-15T17:30:00.000Z')
  assert.equal(isoToLocalDateTime(iso,'America/Los_Angeles'),'2026-06-15T10:30')
})

test('rejects local times skipped by a daylight-saving transition',()=>{
  assert.throws(()=>localDateTimeToIso('2026-03-08T02:30','America/Los_Angeles'),/daylight-saving/)
})
