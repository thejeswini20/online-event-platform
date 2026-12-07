import mongoose from 'mongoose'
import { Event } from '../models.js'
import type { NormalizedEvent } from '../sources/rss.js'

export type IngestionCounts={
  fetched:number
  accepted:number
  inserted:number
  updated:number
  verifiedFree:number
  priceUnverified:number
  paid:number
  duplicates:number
}

function escapedRegex(input:string) {
  return input.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
}

function isDuplicateKey(error:unknown) {
  return error instanceof mongoose.mongo.MongoServerError&&error.code===11000
}

export async function ingestEvents(
  events:NormalizedEvent[],
  onInserted?:(eventId:string,event:NormalizedEvent)=>Promise<void>,
):Promise<IngestionCounts> {
  const counts:IngestionCounts={fetched:events.length,accepted:0,inserted:0,updated:0,verifiedFree:0,priceUnverified:0,paid:0,duplicates:0}
  for (const event of events) {
    if (event.startAt<new Date()) continue
    counts[event.priceStatus==='verified_free'?'verifiedFree':event.priceStatus==='paid'?'paid':'priceUnverified']++
    const current=await Event.findOne({sourceUrl:event.sourceUrl}).select('_id').lean()
    if (!current) {
      const duplicate=await Event.findOne({
        title:{ $regex:`^${escapedRegex(event.title)}$`,$options:'i' },
        organizer:{ $regex:`^${escapedRegex(event.organizer)}$`,$options:'i' },
        startAt:event.startAt,
      }).select('_id').lean()
      if (duplicate) { counts.duplicates++; continue }
    }
    try {
      const savedEvent=await Event.findOneAndUpdate(
        {sourceUrl:event.sourceUrl},
        {$set:{
          ...event,
          priceEvidenceSource:event.sourceName,
          priceVerifiedAt:event.priceStatus==='unverified'?null:new Date(),
          status:'approved',
        }},
        {upsert:true,returnDocument:'after',runValidators:true,setDefaultsOnInsert:true},
      )
      if (!current) await onInserted?.(String(savedEvent._id),event)
      counts.accepted++
      if (current) counts.updated++
      else counts.inserted++
    } catch(error) {
      if (isDuplicateKey(error)) {counts.duplicates++;continue}
      throw error
    }
  }
  return counts
}
