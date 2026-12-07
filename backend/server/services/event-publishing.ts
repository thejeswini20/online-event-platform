import { Event } from '../models.js'

export async function publishDueEvents(now=new Date()) {
  const due=await Event.find({status:'scheduled',publishAt:{$lte:now},startAt:{$gt:now}})
    .select('_id title category startAt priceStatus').lean()
  const published=[]
  for (const candidate of due) {
    const event=await Event.findOneAndUpdate(
      {_id:candidate._id,status:'scheduled',publishAt:{$lte:now},startAt:{$gt:now}},
      {$set:{status:'approved'},$unset:{publishAt:1}},
      {returnDocument:'after'},
    ).select('_id title category startAt priceStatus').lean()
    if (event) published.push(event)
  }
  return published
}
