import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import { Event, User, UserPreference } from './models.js'

const configuredUri=process.env.MONGODB_URI

test('MongoDB stores, reads, updates, and deduplicates events and hashes users', {skip:!configuredUri}, async t=>{
  const uri=new URL(configuredUri!)
  uri.pathname=`/eventsphere_test_${randomBytes(8).toString('hex')}`
  try {
    await mongoose.connect(uri.toString(),{serverSelectionTimeoutMS:3000})
  } catch(error) {
    t.skip(`MongoDB integration service is unavailable: ${error instanceof Error?error.message:'connection failed'}`)
    return
  }

  try {
    await Promise.all([Event.init(),User.init(),UserPreference.init()])
    const startAt=new Date(Date.now()+14*24*60*60*1000)
    const event=await Event.create({
      title:'Test source event',
      description:'Created by an isolated integration test.',
      organizer:'Integration test source',
      organizerCountry:'Test country',
      continent:'Europe',
      participantCountries:[],
      participantScope:'unspecified',
      category:'Testing',
      startAt,
      timeZone:'Europe/Berlin',
      online:true,
      registrationUrl:'https://events.example.test/register',
      priceStatus:'verified_free',
      priceEvidence:'Explicit zero price in test feed.',
      priceEvidenceSource:'test',
      priceVerifiedAt:new Date(),
      sourceName:'test',
      sourceUrl:`https://events.example.test/${randomBytes(6).toString('hex')}`,
    })
    const loaded=await Event.findById(event._id).lean()
    assert.equal(loaded?.title,'Test source event')

    await Event.updateOne({_id:event._id},{$set:{title:'Updated test source event'}})
    assert.equal((await Event.findById(event._id).lean())?.title,'Updated test source event')

    await assert.rejects(
      Event.create({
        ...event.toObject(),
        title:'Updated test source event',
        _id:new mongoose.Types.ObjectId(),
        sourceUrl:`https://events.example.test/${randomBytes(6).toString('hex')}`,
      }),
      (error:unknown)=>Boolean(error&&typeof error==='object'&&'code' in error&&error.code===11000),
    )

    const password='test-only-password-42'
    const hash=await bcrypt.hash(password,4)
    const user=await User.create({name:'Integration User',email:`${randomBytes(6).toString('hex')}@example.test`,passwordHash:hash})
    await UserPreference.create({user:user._id})
    const stored=await User.findById(user._id).select('+passwordHash').lean()
    assert.notEqual(stored?.passwordHash,password)
    assert.equal(await bcrypt.compare(password,stored?.passwordHash??''),true)
  } finally {
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  }
})
