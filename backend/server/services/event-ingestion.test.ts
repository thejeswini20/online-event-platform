import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import mongoose from 'mongoose'
import { Event } from '../models.js'
import { ingestEvents } from './event-ingestion.js'
import type { NormalizedEvent } from '../sources/rss.js'

const configuredUri=process.env.MONGODB_URI

test('ingestion inserts events, updates sources, and ignores cross-source duplicates', {skip:!configuredUri}, async t=>{
  const uri=new URL(configuredUri!)
  uri.pathname=`/eventsphere_ingest_${randomBytes(8).toString('hex')}`
  try { await mongoose.connect(uri.toString(),{serverSelectionTimeoutMS:3000}) }
  catch(error) {
    t.skip(`MongoDB integration service is unavailable: ${error instanceof Error?error.message:'connection failed'}`)
    return
  }
  try {
    await Event.init()
    const suffix=randomBytes(6).toString('hex')
    const event:NormalizedEvent={
      title:`Feed test ${suffix}`,
      description:'A real test record, isolated to a disposable database.',
      organizer:'onlineworkshop.in integration test',
      organizerCountry:'Test country',
      continent:'Europe',
      participantCountries:[],
      participantScope:'unspecified',
      category:'Testing',
      startAt:new Date(Date.now()+30*24*60*60*1000),
      timeZone:'Europe/Berlin',
      online:true,
      registrationUrl:`https://example.test/register/${suffix}`,
      priceStatus:'verified_free',
      priceEvidence:'Explicit zero-price test fixture.',
      sourceName:'test feed',
      sourceUrl:`https://example.test/events/${suffix}`,
      sourceFeedUrl:'https://example.test/feed.xml',
    }

    const first=await ingestEvents([event])
    assert.equal(first.inserted,1)
    assert.equal(first.verifiedFree,1)
    const stored=await Event.findOne({sourceUrl:event.sourceUrl}).lean()
    assert.equal(stored?.priceStatus,'verified_free')
    assert.ok(stored?.priceVerifiedAt)

    const updated=await ingestEvents([{...event,description:'Updated feed description.'}])
    assert.equal(updated.updated,1)
    assert.equal((await Event.findById(stored?._id).lean())?.description,'Updated feed description.')

    const duplicate=await ingestEvents([{...event,sourceUrl:`https://another.example.test/events/${suffix}`}])
    assert.equal(duplicate.duplicates,1)
    assert.equal(await Event.countDocuments({title:event.title}),1)
  } finally {
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  }
})
