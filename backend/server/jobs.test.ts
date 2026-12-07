import assert from 'node:assert/strict'
import test from 'node:test'
import { BackgroundJobs } from './jobs.js'

test('runs scheduled handlers in a transparent in-process fallback without Redis',async()=>{
  const calls:string[]=[]
  const jobs=new BackgroundJobs({
    intervalMinutes:15,
    pricingIntervalMinutes:1440,
    handlers:{
      'sync-feeds':async()=>{calls.push('sync-feeds')},
      'expire-events':async()=>{calls.push('expire-events')},
      'send-reminders':async()=>{calls.push('send-reminders')},
      'refresh-pricing':async()=>{calls.push('refresh-pricing')},
      'publish-scheduled-events':async()=>{calls.push('publish-scheduled-events')},
    },
  })
  await jobs.start()
  await new Promise(resolve=>setTimeout(resolve,30))
  const status=jobs.getStatus()
  assert.equal(status.mode,'in-process-fallback')
  assert.equal(status.redisConnected,false)
  assert.equal(status.workerRunning,true)
  assert.deepEqual(new Set(calls),new Set(['sync-feeds','expire-events','send-reminders','publish-scheduled-events']))
  await jobs.stop()
  assert.equal(jobs.getStatus().workerRunning,false)
})
