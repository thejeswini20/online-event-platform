import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import multer from 'multer'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { createHash, randomBytes } from 'node:crypto'
import { Category, Event, EventImage, EventSource, NewsletterSubscriber, Notification, Registration, SyncLog, User, UserPreference } from './models.js'
import { databaseStatus, startMongoConnection } from './database/connection.js'
import { configuredFeeds, fetchFeedEvents, type FeedConfig } from './sources/rss.js'
import { BackgroundJobs, type ScheduledJob } from './jobs.js'
import { emailServiceStatus, sendEmail } from './email.js'
import { providerStatuses } from './providers/index.js'
import { devpostConnector } from './providers/devpost.js'
import { eventbriteConnector } from './providers/eventbrite.js'
import { ingestEvents } from './services/event-ingestion.js'
import { publishDueEvents } from './services/event-publishing.js'

const app=express()
app.use(helmet())
function normalizeCorsOrigin(value:string) {
  const parsed=new URL(value)
  if (!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash) {
    throw new Error(`Invalid CORS origin configuration: ${value}`)
  }
  return parsed.origin
}

const corsOriginValues=[
  process.env.CLIENT_URL,
  process.env.FRONTEND_URL,
  ...(process.env.CORS_ORIGINS||'').split(','),
  ...(process.env.NODE_ENV==='production'?[]:['http://localhost:5173','http://127.0.0.1:5173']),
].map(value=>value?.trim()).filter((value):value is string=>Boolean(value))
const allowedCorsOrigins=new Set(corsOriginValues.map(normalizeCorsOrigin))

app.use(cors({
  origin:(origin,callback)=>callback(null,!origin||allowedCorsOrigins.has(origin)),
  credentials:true,
}))
app.use((req,res,next)=>{
  const origin=req.get('Origin')
  if (origin&&!allowedCorsOrigins.has(origin)) return res.status(403).json({error:'Origin is not allowed'})
  next()
})
app.use(express.json({limit:'1mb'}))
app.use('/api/',rateLimit({windowMs:60_000,limit:100,standardHeaders:'draft-7'}))

app.get('/',(_req,res)=>{
  res.json({service:'onlineworkshop.in API',status:'running',health:'/api/health'})
})

const jwtSecret=process.env.JWT_SECRET ?? (process.env.NODE_ENV==='production' ? '' : 'development-only-change-this-secret')
if (!jwtSecret) throw new Error('JWT_SECRET is required in production')
if (process.env.NODE_ENV==='production' && jwtSecret.length<32) throw new Error('JWT_SECRET must be at least 32 characters in production')
const primaryAdminEmail=(process.env.ADMIN_EMAIL||'thejeswinis20@gmail.com').trim().toLowerCase()
const adminBootstrapPassword=process.env.ADMIN_BOOTSTRAP_PASSWORD||undefined
const resetAdminPasswordOnStart=process.env.ADMIN_RESET_PASSWORD_ON_START==='true'
if (adminBootstrapPassword&&(adminBootstrapPassword.length<12||Buffer.byteLength(adminBootstrapPassword,'utf8')>72)) {
  throw new Error('ADMIN_BOOTSTRAP_PASSWORD must be at least 12 characters and no more than 72 UTF-8 bytes')
}
if (resetAdminPasswordOnStart&&!adminBootstrapPassword) {
  throw new Error('ADMIN_BOOTSTRAP_PASSWORD is required when ADMIN_RESET_PASSWORD_ON_START is true')
}

type AuthenticatedRequest=express.Request & {userId:string;role:string}
const sessionCookie='eventsphere_session'

function sessionCookieOptions() {
  return {
    httpOnly:true,
    secure:process.env.NODE_ENV==='production',
    sameSite:process.env.NODE_ENV==='production'?'none' as const:'lax' as const,
    path:'/',
  }
}

function readCookie(request:express.Request,name:string) {
  const encoded=request.headers.cookie?.split(';').map(part=>part.trim()).find(part=>part.startsWith(`${name}=`))?.slice(name.length+1)
  if (!encoded) return undefined
  try { return decodeURIComponent(encoded) } catch { return undefined }
}

function setSessionCookie(response:express.Response,token:string) {
  response.cookie(sessionCookie,token,{...sessionCookieOptions(),maxAge:7*24*60*60*1000})
}

function auth(requiredRole?:'admin'|'organizer') {
  return async (req:express.Request,res:express.Response,next:express.NextFunction) => {
    const token=req.headers.authorization?.replace(/^Bearer /,'') ?? readCookie(req,sessionCookie)
    if (!token) return res.status(401).json({error:'Authentication required'})
    let payload:jwt.JwtPayload
    try {
      payload=jwt.verify(token,jwtSecret) as jwt.JwtPayload
      if (typeof payload.sub!=='string' || typeof payload.role!=='string') return res.status(401).json({error:'Invalid token'})
    } catch { return res.status(401).json({error:'Invalid or expired token'}) }
    try {
      const user=await User.findById(payload.sub).select('role isActive').lean()
      if (!user||user.isActive===false) return res.status(401).json({error:'Account is unavailable'})
      if (requiredRole&&user.role!==requiredRole) return res.status(403).json({error:'Forbidden'})
      Object.assign(req,{userId:String(user._id),role:user.role})
      next()
    } catch(error) { next(error) }
  }
}

async function hasAdminSession(request:express.Request) {
  const token=request.headers.authorization?.replace(/^Bearer /,'') ?? readCookie(request,sessionCookie)
  if (!token) return false
  try {
    const payload=jwt.verify(token,jwtSecret) as jwt.JwtPayload
    if (typeof payload.sub!=='string') return false
    const user=await User.findById(payload.sub).select('role isActive').lean()
    return user?.role==='admin'&&user.isActive!==false
  } catch { return false }
}

function databaseRequired(_req:express.Request,res:express.Response,next:express.NextFunction) {
  if (mongoose.connection.readyState!==1) return res.status(503).json({error:`Database is ${databaseStatus}`,events:[]})
  if (mongoIndexStatus!=='ready') return res.status(503).json({error:`Database indexes are ${mongoIndexStatus}`,events:[]})
  next()
}

function escapedRegex(input:string) {
  return input.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
}

function isValidHttpsUrl(value:string) {
  try { const url=new URL(value); return url.protocol==='https:' && !url.username && !url.password }
  catch { return false }
}

function isValidEventImageUrl(value:string) {
  return /^\/api\/event-images\/[a-f\d]{24}$/i.test(value)
}

function imageHasValidSignature(file:Express.Multer.File) {
  const bytes=file.buffer
  if (file.mimetype==='image/jpeg') return bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff
  if (file.mimetype==='image/png') return bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
  if (file.mimetype==='image/webp') return bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'
  if (file.mimetype==='image/gif') return bytes.length>=6&&['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6))
  return false
}

const eventImageUpload=multer({
  storage:multer.memoryStorage(),
  limits:{fileSize:5*1024*1024,files:1},
  fileFilter:(_req,file,callback)=>{
    callback(null,['image/jpeg','image/png','image/webp','image/gif'].includes(file.mimetype))
  },
})

let backgroundJobs:BackgroundJobs|undefined
let mongoIndexStatus='not_initialized'
mongoose.set('bufferCommands',false)

async function getFeedRegistry():Promise<FeedConfig[]> {
  const configured=configuredFeeds()
  if (mongoose.connection.readyState!==1) return configured
  const stored=await EventSource.find({enabled:true,deletedAt:{$exists:false}}).lean()
  const byUrl=new Map(configured.map(feed=>[feed.url,feed]))
  for (const source of stored) {
    const url=source.url
    byUrl.set(url,{
      id:String(source._id),
      name:source.name,
      url,
      country:source.country,
      region:source.region,
      continent:source.continent,
      timeZone:source.timeZone,
      organizer:source.organizer,
      category:source.category,
      onlineOnly:source.onlineOnly,
    })
  }
  return [...byUrl.values()]
}

async function syncConfiguredFeeds(job?:{data?:Record<string,unknown>}) {
  const feeds=await getFeedRegistry()
  if (!job?.data?.sourceId) {
    try {
      const devpostEvents=await devpostConnector.sync(100)
      const counts=await ingestEvents(devpostEvents)
      console.info(`Devpost public connector synchronized ${counts.accepted} online listings (${counts.inserted} inserted, ${counts.updated} updated, ${counts.duplicates} duplicates)`)
    } catch(error) {
      console.error('Devpost public connector sync failed',error)
    }
    try {
      const eventbriteEvents=await eventbriteConnector.sync(5)
      const counts=await ingestEvents(eventbriteEvents)
      console.info(`Eventbrite public connector synchronized ${counts.accepted} online listings (${counts.inserted} inserted, ${counts.updated} updated, ${counts.duplicates} duplicates)`)
    } catch(error) {
      console.error('Eventbrite public connector sync failed',error)
    }
  }
  const requestedSourceId=typeof job?.data?.sourceId==='string'?job.data.sourceId:undefined
  const selected=requestedSourceId ? feeds.filter(feed=>feed.id===requestedSourceId) : feeds
  if (requestedSourceId && !selected.length) throw new Error('Requested event source is not enabled')
  const failures:string[]=[]
  for (const feed of selected) {
    try { await syncOneFeed(feed) }
    catch(error) {
      const message=error instanceof Error?error.message:String(error)
      failures.push(`${feed.name}: ${message}`)
      console.error(`Event source sync failed for ${feed.name}`,error)
    }
  }
  await publishScheduledEvents()
  if (failures.length) throw new Error(`One or more event feeds failed: ${failures.join('; ')}`)
}

async function syncOneFeed(feed:FeedConfig) {
  const startedAt=new Date()
  const log=await SyncLog.create({sourceId:feed.id,sourceName:feed.name,feedUrl:feed.url,status:'running',startedAt})
  try {
    const events=await fetchFeedEvents(feed)
    const counts=await ingestEvents(events,async(eventId,event)=>{
      if (event.priceStatus!=='verified_free') return
      try { await notifyMatchingUsers({...event,_id:eventId}) }
      catch(error) { console.error(`New-event notifications failed for ${eventId}`,error) }
    })
    await log.updateOne({$set:{...counts,status:'succeeded',completedAt:new Date()}})
    if (feed.id) await EventSource.updateOne({_id:feed.id},{$set:{lastSyncAt:new Date(),lastSyncStatus:'succeeded',lastSyncError:undefined},$inc:{importedCount:counts.inserted}})
  } catch (error) {
    await log.updateOne({$set:{status:'failed',error:error instanceof Error?error.message:String(error),completedAt:new Date()}})
    if (feed.id) await EventSource.updateOne({_id:feed.id},{$set:{lastSyncAt:new Date(),lastSyncStatus:'failed',lastSyncError:error instanceof Error?error.message:String(error)}})
    throw error
  }
}

async function notifyUser(input:{
  userId:string
  eventId?:string
  type:'deadline'|'upcoming'|'new_event'|'event_update'
  title:string
  message:string
  dedupeKey:string
}) {
  const [user,preference]=await Promise.all([
    User.findById(input.userId).select('email name').lean(),
    UserPreference.findOne({user:input.userId}).lean(),
  ])
  if (!user || (preference?.inAppEnabled===false && preference.emailEnabled!==true)) return
  if (input.type==='deadline'&&preference?.deadlineReminders===false) return
  if (input.type==='upcoming'&&preference?.upcomingReminders===false) return
  if (input.type==='new_event'&&preference?.newEventAlerts===false) return
  const notification=await Notification.findOneAndUpdate(
    {dedupeKey:input.dedupeKey},
    {$setOnInsert:{
      user:input.userId,event:input.eventId,type:input.type,title:input.title,message:input.message,
      emailStatus:preference?.emailEnabled?'pending':'not_requested',
    }},
    {upsert:true,returnDocument:'after',setDefaultsOnInsert:true},
  )
  if (!preference?.emailEnabled || notification.emailStatus==='accepted') return
  try {
    const result=await sendEmail({to:user.email,subject:input.title,text:input.message})
    await Notification.updateOne({_id:notification._id},{$set:{emailStatus:'accepted',emailError:undefined}})
    console.info(`SMTP accepted notification ${notification._id} for ${user.email}`)
    return result
  } catch(error) {
    const message=error instanceof Error?error.message:String(error)
    await Notification.updateOne({_id:notification._id},{$set:{emailStatus:'failed',emailError:message}})
    console.error(`Email provider did not accept notification ${notification._id}`,error)
  }
}

async function notifyMatchingUsers(event:{_id:string;title:string;category:string;startAt:Date}) {
  const preferences=await UserPreference.find({
    newEventAlerts:true,
    $or:[{categories:{$size:0}},{categories:event.category}],
  }).select('user').lean()
  await Promise.all(preferences.map(preference=>notifyUser({
    userId:String(preference.user),
    eventId:String(event._id),
    type:'new_event',
    title:'New free event matches your interests',
    message:`${event.title} starts ${event.startAt.toISOString()}. Review workshop and registration details on onlineworkshop.in.`,
    dedupeKey:`new:${preference.user}:${event._id}`,
  })))
}

async function sendReminders() {
  const now=new Date()
  const horizon=new Date(now.getTime()+24*60*60*1000)
  const [closingEvents,upcomingEvents]=await Promise.all([
    Event.find({status:'approved',priceStatus:'verified_free',deadline:{$gte:now,$lte:horizon}}).select('_id title deadline').lean(),
    Event.find({status:'approved',priceStatus:'verified_free',startAt:{$gte:now,$lte:horizon}}).select('_id title startAt').lean(),
  ])
  for (const [type,events] of [['deadline',closingEvents],['upcoming',upcomingEvents]] as const) {
    if (!events.length) continue
    const registrations=await Registration.find({
      event:{$in:events.map(event=>event._id)},
      status:{$in:['registered','external_registered']},
    }).select('user event').lean()
    const eventById=new Map(events.map(event=>[String(event._id),event]))
    await Promise.all(registrations.map(registration=>{
      const event=eventById.get(String(registration.event))
      if (!event) return Promise.resolve()
      return notifyUser({
        userId:String(registration.user),
        eventId:String(event._id),
        type,
        title:type==='deadline'?'Registration deadline approaching':'Your event starts soon',
        message:type==='deadline'
          ?`Registration for ${event.title} closes ${event.deadline?.toISOString()}.`
          :`${event.title} starts ${event.startAt?.toISOString()}.`,
        dedupeKey:`${type}:${registration.user}:${event._id}`,
      })
    }))
  }
}

async function expireEvents() {
  const now=new Date()
  await Event.updateMany(
    {
      status:{$in:['approved','scheduled']},
      $or:[
        {deadline:{$lt:now}},
        {deadline:{$exists:false},endAt:{$lt:now}},
        {deadline:{$exists:false},endAt:{$exists:false},startAt:{$lt:now}},
      ],
    },
    {$set:{status:'expired'},$unset:{publishAt:1}},
  )
}

async function publishScheduledEvents() {
  const now=new Date()
  const published=await publishDueEvents(now)
  await Promise.all(published.filter(event=>event.priceStatus==='verified_free').map(event=>notifyMatchingUsers({
    _id:String(event._id),title:event.title,category:event.category,startAt:event.startAt,
  })))
  await expireEvents()
}

app.get('/api/health',async(_req,res,next)=>{
  try {
    let mongoConnected=false
    let mongoError:string|undefined
    if (mongoose.connection.readyState===1 && mongoose.connection.db) {
      let timeout:NodeJS.Timeout|undefined
      try {
        await Promise.race([
          mongoose.connection.db.admin().ping(),
          new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('MongoDB health ping timed out')),1500)}),
        ])
        mongoConnected=true
      } catch(error) { mongoError=error instanceof Error?error.message:String(error) }
      finally { if (timeout) clearTimeout(timeout) }
    }
    const redis=backgroundJobs?.getStatus()??{mode:'stopped',redisConnected:false,workerRunning:false}
    const feeds=mongoConnected?await getFeedRegistry():[]
    const [totalEvents,verifiedFree,lastSync]=mongoConnected?await Promise.all([
      Event.countDocuments(),
      Event.countDocuments({priceStatus:'verified_free',status:'approved',online:true}),
      SyncLog.findOne({status:'succeeded'}).sort({completedAt:-1}).select('completedAt sourceName').lean(),
    ]):[0,0,null]
    const lastSuccessfulSync=lastSync?.completedAt?.toISOString()??null
    const rssStatus=feeds.length===0?'not_configured':lastSuccessfulSync?'connected':'configured_no_successful_sync'
    const healthy=mongoConnected&&mongoIndexStatus==='ready'&&redis.redisConnected&&redis.workerRunning&&rssStatus==='connected'
    res.status(healthy?200:503).json({
      overall:healthy?'healthy':'degraded',
      api:'connected',
      mongodb:{status:mongoConnected?'connected':databaseStatus,indexes:mongoIndexStatus,...(mongoError?{error:mongoError}:{})},
      redis:{status:redis.redisConnected?'connected':'not_connected'},
      worker:{status:redis.workerRunning?redis.mode:'not_running'},
      rss:{status:rssStatus,configuredSources:feeds.length,lastSuccessfulSync},
      providers:providerStatuses(),
      email:{...emailServiceStatus()},
      totalImportedEvents:totalEvents,
      verifiedFreeEvents:verifiedFree,
    })
  } catch(error){ next(error) }
})

app.get('/api/coverage',async (_req,res,next)=>{
  try {
    const feeds=await getFeedRegistry()
    if (mongoose.connection.readyState!==1) {
      return res.json({database:'not connected',sources:feeds.map(feed=>({name:feed.name,country:feed.country,continent:feed.continent,status:'configured; awaiting database and sync'})),countries:[],continents:[],regions:[],categories:[]})
    }
    const [countries,continents,regions,categories,latestSync,importedSources]=await Promise.all([
      Event.distinct('organizerCountry',{status:'approved',priceStatus:'verified_free',online:true}),
      Event.distinct('continent',{status:'approved',priceStatus:'verified_free',online:true}),
      Event.distinct('organizerRegion',{status:'approved',priceStatus:'verified_free',online:true,organizerRegion:{$ne:null}}),
      Event.distinct('category',{status:'approved',priceStatus:'verified_free',online:true}),
      SyncLog.aggregate([
        {$sort:{startedAt:-1}},
        {$group:{_id:'$sourceName',status:{$first:'$status'},completedAt:{$first:'$completedAt'},error:{$first:'$error'}}},
      ]),
      Event.aggregate([
        {$match:{status:'approved',priceStatus:'verified_free',online:true,startAt:{$gte:new Date()}}},
        {$group:{_id:'$sourceName',country:{$first:'$organizerCountry'},continent:{$first:'$continent'}}},
      ]),
    ])
    const lastByName=new Map(latestSync.map(log=>[log._id,log]))
    const configuredNames=new Set(feeds.map(feed=>feed.name.toLowerCase()))
    res.json({
      database:'connected',
      countries,continents,regions,categories,
      sources:[
        ...feeds.map(feed=>({name:feed.name,country:feed.country,continent:feed.continent,...(lastByName.get(feed.id??feed.name)??lastByName.get(feed.name)??{status:'never synced'})})),
        ...importedSources.filter(source=>!configuredNames.has(source._id.toLowerCase()))
          .map(source=>({name:source._id,country:source.country,continent:source.continent,status:'curated import'})),
      ],
    })
  } catch(error){ next(error) }
})

app.get('/api/event-images/:id',databaseRequired,async(req,res,next)=>{
  try {
    const imageId=typeof req.params.id==='string'?req.params.id:''
    if (!imageId) return res.status(404).json({error:'Event image not found'})
    const imageUrl=`/api/event-images/${imageId}`
    const publiclyPublished=await Event.exists({
      cover:imageUrl,status:'approved',online:true,startAt:{$gte:new Date()},
    })
    if (!publiclyPublished&&!await hasAdminSession(req)) {
      const ownerSession=await authUserOwnsImage(req,imageId)
      if (!ownerSession) return res.status(404).json({error:'Event image not found'})
    }
    const image=await EventImage.findById(imageId).select('contentType data')
    if (!image) return res.status(404).json({error:'Event image not found'})
    res.set('Cache-Control','no-store')
    res.set('X-Content-Type-Options','nosniff')
    res.type(image.contentType).send(image.data)
  } catch(error){ next(error) }
})

async function authUserOwnsImage(request:express.Request,imageId:string) {
  const token=request.headers.authorization?.replace(/^Bearer /,'') ?? readCookie(request,sessionCookie)
  if (!token) return false
  try {
    const payload=jwt.verify(token,jwtSecret) as jwt.JwtPayload
    if (typeof payload.sub!=='string') return false
    const user=await User.findById(payload.sub).select('isActive').lean()
    if (!user||user.isActive===false) return false
    return Boolean(await EventImage.exists({_id:imageId,uploadedBy:payload.sub}))
  } catch { return false }
}

app.get('/api/categories',databaseRequired,async(_req,res,next)=>{
  try {
    const [categories,counts]=await Promise.all([
      Category.find({active:true}).sort({sortOrder:1,name:1}).lean(),
      Event.aggregate([
        {$match:{status:'approved',online:true,startAt:{$gte:new Date()}}},
        {$group:{_id:'$category',count:{$sum:1}}},
      ]),
    ])
    const countsByName=new Map(counts.map(item=>[item._id,item.count]))
    res.json({categories:categories.map(item=>({...item,workshopCount:countsByName.get(item.name)??0}))})
  } catch(error){ next(error) }
})

app.post('/api/newsletter',databaseRequired,async(req,res,next)=>{
  try {
    const body=z.object({email:z.string().email().max(254)}).strict().parse(req.body)
    const subscriber=await NewsletterSubscriber.findOneAndUpdate(
      {email:body.email.toLowerCase()},
      {$set:{active:true}},
      {upsert:true,returnDocument:'after',setDefaultsOnInsert:true},
    ).select('email')
    res.status(202).json({message:'You’re on the workshop updates list. Email delivery will begin when a newsletter provider is configured.',email:subscriber?.email})
  } catch(error){ next(error) }
})

app.get('/api/events',databaseRequired,async (req,res,next)=>{
  try {
    const page=Math.max(Number(req.query.page)||1,1)
    const limit=Math.min(Math.max(Number(req.query.limit)||12,1),50)
    const filter:Record<string,unknown>={online:true,status:'approved',startAt:{$gte:new Date()}}
    if (typeof req.query.price==='string'&&req.query.price) {
      const priceFilters:Record<string,string>={free:'verified_free',paid:'paid',unverified:'unverified'}
      const price=req.query.price
      if (!priceFilters[price]) return res.status(400).json({error:'Invalid price filter'})
      filter.priceStatus=priceFilters[price]
    }
    if (req.query.featured==='true') filter.featured=true
    if (req.query.trending==='true') filter.trending=true
    if (req.query.editorsPick==='true') filter.editorsPick=true
    if (typeof req.query.category==='string' && req.query.category) filter.category=req.query.category
    if (typeof req.query.country==='string' && req.query.country) filter.organizerCountry=req.query.country
    if (typeof req.query.continent==='string' && req.query.continent) filter.continent=req.query.continent
    if (typeof req.query.region==='string' && req.query.region) filter.organizerRegion=req.query.region
    if (typeof req.query.search==='string' && req.query.search.trim()) {
      const search=new RegExp(escapedRegex(req.query.search.trim().slice(0,100)),'i')
      filter.$or=[{title:search},{organizer:search},{category:search},{description:search}]
    }
    if (typeof req.query.from==='string' || typeof req.query.to==='string') {
      const dateRange:Record<string,Date>={}
      if (typeof req.query.from==='string' && !Number.isNaN(Date.parse(req.query.from))) dateRange.$gte=new Date(req.query.from)
      if (typeof req.query.to==='string' && !Number.isNaN(Date.parse(req.query.to))) dateRange.$lte=new Date(req.query.to)
      if (Object.keys(dateRange).length) filter.startAt=dateRange
    }
    if (req.query.closingSoon==='true') filter.deadline={$gte:new Date(),$lte:new Date(Date.now()+7*24*60*60*1000)}
    if (typeof req.query.difficulty==='string'&&req.query.difficulty) {
      if (!['Beginner','Intermediate','Advanced'].includes(req.query.difficulty)) return res.status(400).json({error:'Invalid difficulty filter'})
      filter.difficulty=req.query.difficulty
    }
    for (const key of ['beginnerFriendly','certificateAvailable','studentEligible','professionalEligible']) {
      if (req.query[key]==='true') filter[key]=true
    }
    if (req.query.eligibility==='students') filter.studentEligible=true
    if (req.query.eligibility==='professionals') filter.professionalEligible=true
    if (req.query.eligibility==='none') filter.$and=[{$or:[{studentEligible:{$exists:false}},{studentEligible:null}]},{$or:[{professionalEligible:{$exists:false}},{professionalEligible:null}]}]
    const eventsQuery=Event.find(filter)
    if (req.query.sort==='newest') eventsQuery.sort({createdAt:-1,startAt:1})
    else eventsQuery.sort({startAt:1})
    const [events,total]=await Promise.all([
      eventsQuery.skip((page-1)*limit).limit(limit).lean(),
      Event.countDocuments(filter),
    ])
    res.json({events,total,page,hasMore:page*limit<total})
  } catch(error){ next(error) }
})

app.get('/api/events/:id',databaseRequired,async(req,res,next)=>{
  try {
    const event=await Event.findOneAndUpdate({
      _id:req.params.id,status:'approved',online:true,startAt:{$gte:new Date()},
    },{$inc:{viewCount:1}},{returnDocument:'after'}).lean()
    if (!event) return res.status(404).json({error:'Workshop not found'})
    res.json({event})
  } catch(error){ next(error) }
})

app.post('/api/auth/register',databaseRequired,async (req,res,next)=>{
  try {
    const body=z.object({
      name:z.string().min(2).max(80),email:z.string().trim().toLowerCase().email().max(254),password:z.string().min(8).max(72),
      role:z.enum(['learner','organizer']).default('learner'),
    }).strict().parse(req.body)
    if (await User.exists({email:body.email})) return res.status(409).json({error:'Email already registered'})
    const user=await User.create({name:body.name,email:body.email,role:body.role,passwordHash:await bcrypt.hash(body.password,12)})
    await UserPreference.create({user:user._id})
    const token=jwt.sign({sub:user.id,role:user.role},jwtSecret,{expiresIn:'7d'})
    setSessionCookie(res,token)
    res.status(201).json({user:{id:user.id,name:user.name,email:user.email,role:user.role}})
  } catch(error){ next(error) }
})

app.post('/api/auth/login',databaseRequired,async (req,res,next)=>{
  try {
    const body=z.object({email:z.string().trim().toLowerCase().email(),password:z.string().min(1)}).parse(req.body)
    const user=await User.findOne({email:body.email})
    if (!user || user.isActive===false || !(await bcrypt.compare(body.password,user.passwordHash))) return res.status(401).json({error:'Invalid email or password'})
    const token=jwt.sign({sub:user.id,role:user.role},jwtSecret,{expiresIn:'7d'})
    setSessionCookie(res,token)
    res.json({user:{id:user.id,name:user.name,email:user.email,role:user.role}})
  } catch(error){ next(error) }
})

app.post('/api/auth/logout',(_req,res)=>{
  res.clearCookie(sessionCookie,sessionCookieOptions())
  res.status(204).end()
})

app.get('/api/auth/me',auth(),databaseRequired,async(req,res,next)=>{
  try {
    const user=await User.findById((req as AuthenticatedRequest).userId).select('name email role interests').lean()
    if (!user) return res.status(401).json({error:'Account no longer exists'})
    res.json({user:{id:String(user._id),name:user.name,email:user.email,role:user.role,interests:user.interests}})
  } catch(error){ next(error) }
})

app.post('/api/auth/forgot-password',databaseRequired,async(req,res,next)=>{
  try {
    if (!emailServiceStatus().configured) return res.status(503).json({error:'Password reset is unavailable until SMTP is configured'})
    const body=z.object({email:z.string().email().max(254)}).parse(req.body)
    const user=await User.findOne({email:body.email})
    if (user) {
      const resetToken=randomBytes(32).toString('hex')
      user.resetTokenHash=createHash('sha256').update(resetToken).digest('hex')
      user.resetTokenExpiresAt=new Date(Date.now()+60*60*1000)
      await user.save()
      const resetUrl=new URL('/reset-password',process.env.CLIENT_URL||'http://localhost:5173')
      resetUrl.searchParams.set('token',resetToken)
      try {
        await sendEmail({
          to:user.email,
          subject:'Reset your onlineworkshop.in password',
          text:`Use this one-time link within one hour to reset your password: ${resetUrl.toString()}`,
        })
      } catch(error) {
        user.resetTokenHash=undefined
        user.resetTokenExpiresAt=undefined
        await user.save()
        return res.status(503).json({error:'Email provider did not accept the password reset message'})
      }
    }
    res.status(202).json({message:'If the account exists, reset instructions were accepted by the configured email provider.'})
  } catch(error){ next(error) }
})

app.post('/api/auth/reset-password',databaseRequired,async(req,res,next)=>{
  try {
    const body=z.object({token:z.string().length(64),password:z.string().min(8).max(72)}).parse(req.body)
    const tokenHash=createHash('sha256').update(body.token).digest('hex')
    const user=await User.findOne({resetTokenHash:tokenHash,resetTokenExpiresAt:{$gt:new Date()}})
    if (!user) return res.status(400).json({error:'Reset token is invalid or expired'})
    user.passwordHash=await bcrypt.hash(body.password,12)
    user.resetTokenHash=undefined
    user.resetTokenExpiresAt=undefined
    await user.save()
    res.json({message:'Password reset successfully'})
  } catch(error){ next(error) }
})

app.get('/api/users/me',auth(),databaseRequired,async(req,res,next)=>{
  try {
    const userId=(req as AuthenticatedRequest).userId
    const [user,preferences]=await Promise.all([
      User.findById(userId).select('name email role interests savedEvents').lean(),
      UserPreference.findOne({user:userId}).lean(),
    ])
    if (!user) return res.status(404).json({error:'User not found'})
    res.json({user,preferences:preferences??null})
  } catch(error){ next(error) }
})

app.get('/api/users/me/saved',auth(),databaseRequired,async(req,res,next)=>{
  try {
    const user=await User.findById((req as AuthenticatedRequest).userId)
      .select('savedEvents')
      .populate({path:'savedEvents',match:{status:'approved',online:true,startAt:{$gte:new Date()}},options:{sort:{startAt:1}}})
      .lean()
    res.json({events:user?.savedEvents??[]})
  } catch(error){ next(error) }
})

app.patch('/api/users/me/preferences',auth(),databaseRequired,async(req,res,next)=>{
  try {
    const body=z.object({
      country:z.string().max(100).optional(),
      timeZone:z.string().max(100).optional(),
      categories:z.array(z.string().max(100)).max(100).optional(),
      emailEnabled:z.boolean().optional(),
      inAppEnabled:z.boolean().optional(),
      deadlineReminders:z.boolean().optional(),
      upcomingReminders:z.boolean().optional(),
      newEventAlerts:z.boolean().optional(),
    }).strict().parse(req.body)
    if (body.timeZone) {
      try { new Intl.DateTimeFormat('en',{timeZone:body.timeZone}) }
      catch { return res.status(400).json({error:'Invalid time zone'}) }
    }
    const preferences=await UserPreference.findOneAndUpdate(
      {user:(req as AuthenticatedRequest).userId},
      {$set:body},
      {upsert:true,returnDocument:'after',runValidators:true,setDefaultsOnInsert:true},
    ).lean()
    res.json({preferences})
  } catch(error){ next(error) }
})

app.get('/api/users/me/registrations',auth(),databaseRequired,async(req,res,next)=>{
  try {
    const registrations=await Registration.find({user:(req as AuthenticatedRequest).userId})
      .sort({createdAt:-1})
      .populate({path:'event',select:'title startAt timeZone organizerCountry registrationUrl status'})
      .lean()
    res.json({registrations})
  } catch(error){ next(error) }
})

app.get('/api/organizer/workshops',auth('organizer'),databaseRequired,async(req,res,next)=>{
  try {
    const events=await Event.find({submittedBy:(req as AuthenticatedRequest).userId}).sort({updatedAt:-1}).lean()
    res.json({events})
  } catch(error){ next(error) }
})

app.put('/api/organizer/workshops/:id',auth('organizer'),databaseRequired,async(req,res,next)=>{
  try {
    const body=z.object({
      title:z.string().trim().min(3).max(240),
      description:z.string().max(20_000).optional(),
      organizer:z.string().trim().min(2).max(200),
      organizerCountry:z.string().trim().min(2).max(100),
      organizerRegion:z.string().trim().max(100).optional(),
      continent:z.string().trim().min(2).max(50),
      category:z.string().trim().min(2).max(100),
      startAt:z.coerce.date(),
      endAt:z.coerce.date().optional(),
      deadline:z.coerce.date().optional(),
      timeZone:z.string().trim().min(1).max(100),
      platform:z.string().trim().max(100).optional(),
      registrationUrl:z.string().url().refine(isValidHttpsUrl),
      sourceName:z.string().trim().min(2).max(200),
      sourceUrl:z.string().url().refine(isValidHttpsUrl),
      cover:z.string().trim().max(1000).refine(value=>isValidHttpsUrl(value)||isValidEventImageUrl(value)).optional(),
      priceStatus:z.enum(['paid','unverified']).default('unverified'),
      difficulty:z.enum(['Beginner','Intermediate','Advanced']).default('Beginner'),
      durationMinutes:z.number().int().min(1).max(1440).optional(),
      whatYouLearn:z.array(z.string().trim().min(1).max(300)).max(30).default([]),
      prerequisites:z.array(z.string().trim().min(1).max(300)).max(30).default([]),
      recordingAvailable:z.boolean().optional(),
      certificateAvailable:z.boolean().optional(),
    }).strict().superRefine((workshop,context)=>{
      if (workshop.startAt<=new Date()) context.addIssue({code:'custom',path:['startAt'],message:'Workshop start time must be in the future'})
      if (workshop.endAt&&workshop.endAt<=workshop.startAt) context.addIssue({code:'custom',path:['endAt'],message:'End time must follow the start time'})
      if (workshop.deadline&&workshop.deadline>=workshop.startAt) context.addIssue({code:'custom',path:['deadline'],message:'Registration deadline must be before the workshop starts'})
      try { new Intl.DateTimeFormat('en',{timeZone:workshop.timeZone}) }
      catch { context.addIssue({code:'custom',path:['timeZone'],message:'Invalid IANA time zone'}) }
    }).parse(req.body)
    const current=await Event.findOne({_id:req.params.id,submittedBy:(req as AuthenticatedRequest).userId})
    if (!current) return res.status(404).json({error:'Workshop submission not found'})
    if (!['pending','rejected'].includes(current.status)) return res.status(409).json({error:'Only pending or rejected submissions can be edited'})
    if (!await validateAdminEventImage(body.cover)) return res.status(400).json({error:'Uploaded workshop banner was not found'})
    const event=await Event.findOneAndUpdate(
      {_id:current._id,submittedBy:(req as AuthenticatedRequest).userId,status:current.status,updatedAt:current.updatedAt},
      {$set:{
        ...body,status:'pending',online:true,priceEvidence:null,priceEvidenceSource:null,priceVerifiedAt:null,
        participantScope:'unspecified',participantCountries:[],submittedBy:(req as AuthenticatedRequest).userId,
      }},
      {returnDocument:'after',runValidators:true},
    )
    if (!event) return res.status(409).json({error:'Workshop submission changed while it was being edited'})
    if (current.cover!==event.cover) await removeEventImageIfUnused(current.cover)
    res.json({event})
  } catch(error){ next(error) }
})

app.get('/api/users/me/notifications',auth(),databaseRequired,async(req,res,next)=>{
  try {
    const notifications=await Notification.find({user:(req as AuthenticatedRequest).userId}).sort({createdAt:-1}).limit(100).lean()
    res.json({notifications})
  } catch(error){ next(error) }
})

app.patch('/api/users/me/notifications/:id/read',auth(),databaseRequired,async(req,res,next)=>{
  try {
    const notification=await Notification.findOneAndUpdate(
      {_id:req.params.id,user:(req as AuthenticatedRequest).userId},
      {$set:{readAt:new Date()}},
      {returnDocument:'after'},
    )
    if (!notification) return res.status(404).json({error:'Notification not found'})
    res.json({notification})
  } catch(error){ next(error) }
})

app.post('/api/events',auth('organizer'),databaseRequired,async (req,res,next)=>{
  try {
    const body=z.object({
      title:z.string().min(3).max(240),description:z.string().max(20_000).optional(),organizer:z.string().min(2).max(200),
      organizerCountry:z.string().min(2).max(100),organizerRegion:z.string().max(100).optional(),
      continent:z.string().min(2).max(50),participantCountries:z.array(z.string().max(100)).max(250).optional(),
      participantScope:z.enum(['global','international','country','unspecified']).optional(),category:z.string().min(2).max(100),
      startAt:z.coerce.date(),endAt:z.coerce.date().optional(),deadline:z.coerce.date().optional(),
      timeZone:z.string().min(1),platform:z.string().max(100).optional(),online:z.literal(true),
      priceStatus:z.enum(['paid','unverified']).default('unverified'),
      difficulty:z.enum(['Beginner','Intermediate','Advanced']).default('Beginner'),
      durationMinutes:z.number().int().min(1).max(1440).optional(),
      whatYouLearn:z.array(z.string().trim().min(1).max(300)).max(30).default([]),
      prerequisites:z.array(z.string().trim().min(1).max(300)).max(30).default([]),
      recordingAvailable:z.boolean().optional(),
      beginnerFriendly:z.boolean().optional(),certificateAvailable:z.boolean().optional(),
      studentEligible:z.boolean().optional(),professionalEligible:z.boolean().optional(),
      registrationUrl:z.string().url().refine(isValidHttpsUrl),
      cover:z.string().trim().max(1000).refine(value=>isValidHttpsUrl(value)||isValidEventImageUrl(value)).optional(),
      sourceName:z.string().min(2).max(200),sourceUrl:z.string().url().refine(isValidHttpsUrl),
    }).parse(req.body)
    if (body.startAt<=new Date()) return res.status(400).json({error:'Event start time must be in the future'})
    if (body.endAt && body.endAt<=body.startAt) return res.status(400).json({error:'Event end time must be after its start time'})
    if (body.deadline&&body.deadline>=body.startAt) return res.status(400).json({error:'Registration deadline must be before the event starts'})
    try { new Intl.DateTimeFormat('en',{timeZone:body.timeZone}) }
    catch { return res.status(400).json({error:'Invalid IANA time zone'}) }
    if (body.cover&&isValidEventImageUrl(body.cover)) {
      const ownsImage=await EventImage.exists({_id:body.cover.split('/').pop(),uploadedBy:(req as AuthenticatedRequest).userId})
      if (!ownsImage) return res.status(403).json({error:'You can only use banners uploaded to your account'})
    }
    const event=await Event.create({...body,submittedBy:(req as AuthenticatedRequest).userId,status:'pending'})
    res.status(201).json({event})
  } catch(error){ next(error) }
})

app.post('/api/events/:id/register',auth(),databaseRequired,async (req,res,next)=>{
  try {
    const event=await Event.findOne({_id:req.params.id,status:'approved',online:true,startAt:{$gte:new Date()}})
    if (!event) return res.status(404).json({error:'Workshop not found'})
    const body=z.object({externallyConfirmed:z.literal(true)}).parse(req.body)
    const userId=(req as AuthenticatedRequest).userId
    const registration=await Registration.findOneAndUpdate(
      {user:userId,event:event.id},
      {$set:{status:'external_registered',externallyConfirmed:body.externallyConfirmed}},
      {upsert:true,returnDocument:'after',setDefaultsOnInsert:true},
    )
    res.json({registration,notice:'Recorded as externally registered; onlineworkshop.in did not submit the organizer registration.'})
  } catch(error){ next(error) }
})

app.post('/api/users/me/saved/:eventId',auth(),databaseRequired,async (req,res,next)=>{
  try {
    const event=await Event.findOne({_id:req.params.eventId,status:'approved',online:true,startAt:{$gte:new Date()}}).select('_id')
    if (!event) return res.status(404).json({error:'Workshop not found'})
    const user=await User.findByIdAndUpdate((req as AuthenticatedRequest).userId,{$addToSet:{savedEvents:event._id}},{returnDocument:'after'}).select('savedEvents')
    res.json({savedEvents:user?.savedEvents??[]})
  } catch(error){ next(error) }
})

app.delete('/api/users/me/saved/:eventId',auth(),databaseRequired,async (req,res,next)=>{
  try {
    const user=await User.findByIdAndUpdate((req as AuthenticatedRequest).userId,{$pull:{savedEvents:req.params.eventId}},{returnDocument:'after'}).select('savedEvents')
    res.json({savedEvents:user?.savedEvents??[]})
  } catch(error){ next(error) }
})

const feedSourceSchema=z.object({
  name:z.string().min(2).max(200).trim(),
  url:z.string().url().refine(isValidHttpsUrl,'RSS/Atom sources must use HTTPS'),
  country:z.string().min(2).max(100).trim(),
  region:z.string().max(100).trim().optional(),
  continent:z.string().min(2).max(50).trim(),
  timeZone:z.string().min(1).max(100).trim(),
  organizer:z.string().max(200).trim().optional(),
  category:z.string().max(100).trim().optional(),
  onlineOnly:z.boolean().default(false),
  enabled:z.boolean().default(true),
}).strict().superRefine((feed,context)=>{
  try { new Intl.DateTimeFormat('en',{timeZone:feed.timeZone}) }
  catch { context.addIssue({code:'custom',path:['timeZone'],message:'Invalid IANA time zone'}) }
})

const adminEventSchema=z.object({
  title:z.string().trim().min(3).max(240),
  description:z.string().max(20_000).optional(),
  organizer:z.string().trim().min(2).max(200),
  organizerCountry:z.string().trim().min(2).max(100),
  organizerRegion:z.string().trim().max(100).optional(),
  continent:z.string().trim().min(2).max(50),
  participantCountries:z.array(z.string().trim().max(100)).max(250).default([]),
  participantScope:z.enum(['global','international','country','unspecified']).default('unspecified'),
  category:z.string().trim().min(2).max(100),
  startAt:z.coerce.date(),
  endAt:z.coerce.date().optional(),
  deadline:z.coerce.date().optional(),
  timeZone:z.string().trim().min(1).max(100),
  platform:z.string().trim().max(100).optional(),
  registrationUrl:z.string().url().refine(isValidHttpsUrl),
  cover:z.string().trim().max(1000).refine(value=>isValidHttpsUrl(value)||isValidEventImageUrl(value)).optional(),
  priceStatus:z.enum(['verified_free','unverified','paid']).default('unverified'),
  priceEvidence:z.string().trim().max(3000).optional(),
  sourceName:z.string().trim().min(2).max(200).optional(),
  sourceUrl:z.string().url().refine(isValidHttpsUrl).optional(),
  beginnerFriendly:z.boolean().optional(),
  certificateAvailable:z.boolean().optional(),
  studentEligible:z.boolean().optional(),
  professionalEligible:z.boolean().optional(),
  difficulty:z.enum(['Beginner','Intermediate','Advanced']).default('Beginner'),
  durationMinutes:z.number().int().min(1).max(1440).optional(),
  whatYouLearn:z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  prerequisites:z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  recordingAvailable:z.boolean().optional(),
  featured:z.boolean().default(false),
  trending:z.boolean().default(false),
  editorsPick:z.boolean().default(false),
  sponsored:z.boolean().default(false),
  speakers:z.array(z.object({
    name:z.string().trim().min(1).max(150),
    role:z.string().trim().max(150).optional(),
    bio:z.string().trim().max(2000).optional(),
  }).strict()).max(50).default([]),
  agenda:z.array(z.object({
    time:z.string().trim().max(80).optional(),
    title:z.string().trim().min(1).max(200),
    description:z.string().trim().max(2000).optional(),
  }).strict()).max(100).default([]),
  state:z.enum(['draft','published','scheduled']).default('draft'),
  publishAt:z.coerce.date().optional(),
}).strict().superRefine((event,context)=>{
  try { new Intl.DateTimeFormat('en',{timeZone:event.timeZone}) }
  catch { context.addIssue({code:'custom',path:['timeZone'],message:'Invalid IANA time zone'}) }
  if (event.endAt&&event.endAt<=event.startAt) context.addIssue({code:'custom',path:['endAt'],message:'End time must follow the start time'})
  if (event.deadline&&event.deadline>event.startAt) context.addIssue({code:'custom',path:['deadline'],message:'Registration deadline must be before the event starts'})
  if (event.priceStatus==='verified_free'&&!event.priceEvidence) context.addIssue({code:'custom',path:['priceEvidence'],message:'Pricing evidence is required to verify free admission'})
  if (event.state!=='draft'&&event.startAt<=new Date()) context.addIssue({code:'custom',path:['startAt'],message:'Published and scheduled events must start in the future'})
  if (event.state==='scheduled'&&!event.publishAt) context.addIssue({code:'custom',path:['publishAt'],message:'Choose when the event should be published'})
  if (event.publishAt) {
    if (event.state==='scheduled'&&event.publishAt<=new Date()) context.addIssue({code:'custom',path:['publishAt'],message:'Publish time must be in the future'})
    if (event.publishAt>=event.startAt) context.addIssue({code:'custom',path:['publishAt'],message:'Publish time must be before the event starts'})
  }
})

type AdminEventInput=z.infer<typeof adminEventSchema>

function adminEventFields(input:AdminEventInput) {
  const {state,publishAt,...event}=input
  const sourceUrl=event.sourceUrl||event.registrationUrl
  return {
    ...event,
    description:event.description??null,
    organizerRegion:event.organizerRegion??null,
    endAt:event.endAt??null,
    deadline:event.deadline??null,
    platform:event.platform??null,
    cover:event.cover??null,
    sourceName:event.sourceName||event.organizer,
    sourceUrl,
    status:state==='published'?'approved':state,
    publishAt:state==='scheduled'?publishAt:null,
    priceEvidence:event.priceEvidence??null,
    priceEvidenceSource:event.priceEvidence?sourceUrl:null,
    priceVerifiedAt:event.priceStatus==='unverified'?null:new Date(),
    online:true,
  }
}

async function validateAdminEventImage(cover:string|undefined) {
  if (!cover||!isValidEventImageUrl(cover)) return true
  return Boolean(await EventImage.exists({_id:cover.split('/').pop()}))
}

async function removeEventImageIfUnused(cover:string|undefined) {
  if (!cover||!isValidEventImageUrl(cover)) return
  if (!await Event.exists({cover})) await EventImage.deleteOne({_id:cover.split('/').pop()})
}

async function collectAdminEventAnalytics() {
  const [statuses,categories,views,registrations,saved]=await Promise.all([
    Event.aggregate([{$group:{_id:'$status',count:{$sum:1}}}]),
    Event.aggregate([{$group:{_id:'$category',count:{$sum:1}}},{$sort:{count:-1}},{$limit:8}]),
    Event.aggregate([{$group:{_id:null,total:{$sum:'$viewCount'}}}]),
    Registration.countDocuments({status:{$ne:'cancelled'}}),
    User.aggregate([{$unwind:'$savedEvents'},{$count:'count'}]),
  ])
  const statusCounts:Record<string,number>={}
  for (const item of statuses) statusCounts[item._id]=item.count
  return {
    statusCounts,
    categories:categories.map(item=>({name:item._id,count:item.count})),
    views:views[0]?.total??0,
    registrations,
    saves:saved[0]?.count??0,
    total:Object.values(statusCounts).reduce((sum,count)=>sum+Number(count),0),
  }
}

app.get('/api/admin/events/pending',auth('admin'),databaseRequired,async(_req,res,next)=>{
  try {
    const events=await Event.find({status:'pending'}).sort({createdAt:1}).populate('submittedBy','name email').lean()
    res.json({events})
  } catch(error){ next(error) }
})

app.patch('/api/admin/events/:id/review',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const body=z.object({
      decision:z.enum(['approve','reject']),
      priceStatus:z.enum(['verified_free','unverified','paid']).optional(),
      priceEvidence:z.string().trim().max(3000).optional(),
    }).strict().superRefine((review,context)=>{
      if (review.decision==='approve' && !review.priceStatus) {
        context.addIssue({code:'custom',path:['priceStatus'],message:'Choose a price verification status'})
      }
      if (review.decision==='approve' && review.priceStatus==='verified_free' && !review.priceEvidence) {
        context.addIssue({code:'custom',path:['priceEvidence'],message:'Evidence is required to verify free admission'})
      }
    }).parse(req.body)
    if (body.decision==='reject') {
      const event=await Event.findOneAndUpdate(
        {_id:req.params.id,status:'pending'},
        {$set:{status:'rejected'}},
        {returnDocument:'after',runValidators:true},
      )
      if (!event) return res.status(404).json({error:'Pending event submission not found'})
      return res.json({event})
    }

    const submission=await Event.findOne({_id:req.params.id,status:'pending'}).select('sourceUrl')
    if (!submission) return res.status(404).json({error:'Pending event submission not found'})
    const event=await Event.findOneAndUpdate(
      {_id:req.params.id,status:'pending'},
      {$set:{
        status:'approved',
        priceStatus:body.priceStatus,
        priceEvidence:body.priceEvidence,
        priceEvidenceSource:body.priceStatus==='verified_free'?submission.sourceUrl:undefined,
        priceVerifiedAt:body.priceStatus==='unverified'?null:new Date(),
      }},
      {returnDocument:'after',runValidators:true},
    )
    if (!event) return res.status(409).json({error:'Event submission was reviewed by another administrator'})
    res.json({event})
  } catch(error){ next(error) }
})

app.get('/api/admin/events/duplicates',auth('admin'),databaseRequired,async(_req,res,next)=>{
  try {
    const groups=await Event.aggregate([
      {$group:{
        _id:{
          title:{$toLower:{$trim:{input:{$ifNull:['$title','']}}}},
          organizer:{$toLower:{$trim:{input:{$ifNull:['$organizer','']}}}},
          startAt:'$startAt',
        },
        count:{$sum:1},
        events:{$push:{
          _id:'$_id',
          title:'$title',
          organizer:'$organizer',
          startAt:'$startAt',
          status:'$status',
          sourceUrl:'$sourceUrl',
        }},
      }},
      {$match:{count:{$gt:1}}},
      {$sort:{count:-1,'_id.title':1}},
      {$limit:100},
    ])
    res.json({groups})
  } catch(error){ next(error) }
})

app.get('/api/admin/events',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const page=Math.max(Number(req.query.page)||1,1)
    const limit=Math.min(Math.max(Number(req.query.limit)||12,1),50)
    const filter:Record<string,unknown>={}
    if (typeof req.query.status==='string'&&req.query.status&&req.query.status!=='all') {
      const status=req.query.status==='published'?'approved':req.query.status
      if (!['approved','draft','scheduled','pending','rejected','expired','cancelled'].includes(status)) {
        return res.status(400).json({error:'Invalid event status filter'})
      }
      filter.status=status
    }
    if (typeof req.query.priceStatus==='string'&&req.query.priceStatus&&req.query.priceStatus!=='all') {
      if (!['verified_free','unverified','paid'].includes(req.query.priceStatus)) return res.status(400).json({error:'Invalid pricing filter'})
      filter.priceStatus=req.query.priceStatus
    }
    if (typeof req.query.search==='string'&&req.query.search.trim()) {
      const search=new RegExp(escapedRegex(req.query.search.trim().slice(0,100)),'i')
      filter.$or=[{title:search},{organizer:search},{organizerCountry:search},{category:search},{platform:search},{sourceName:search}]
    }
    const [events,total,analytics]=await Promise.all([
      Event.find(filter).sort({updatedAt:-1}).skip((page-1)*limit).limit(limit).lean(),
      Event.countDocuments(filter),
      collectAdminEventAnalytics(),
    ])
    const ids=events.map(event=>event._id)
    const [registrations,saves]=await Promise.all([
      Registration.aggregate([{$match:{event:{$in:ids},status:{$ne:'cancelled'}}},{$group:{_id:'$event',count:{$sum:1}}}]),
      User.aggregate([{$unwind:'$savedEvents'},{$match:{savedEvents:{$in:ids}}},{$group:{_id:'$savedEvents',count:{$sum:1}}}]),
    ])
    const registrationCounts=new Map(registrations.map(item=>[String(item._id),item.count]))
    const saveCounts=new Map(saves.map(item=>[String(item._id),item.count]))
    res.json({
      events:events.map(event=>({
        ...event,
        state:event.status==='approved'?'published':event.status,
        analytics:{
          views:event.viewCount??0,
          registrations:registrationCounts.get(String(event._id))??0,
          saves:saveCounts.get(String(event._id))??0,
        },
      })),
      total,page,limit,hasMore:page*limit<total,analytics,
    })
  } catch(error){ next(error) }
})

app.post('/api/admin/events',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const input=adminEventSchema.parse(req.body)
    if (!await validateAdminEventImage(input.cover)) return res.status(400).json({error:'Uploaded event image was not found'})
    const event=await Event.create(adminEventFields(input))
    if (event.status==='approved'&&event.priceStatus==='verified_free') {
      await notifyMatchingUsers({_id:event.id,title:event.title,category:event.category,startAt:event.startAt})
    }
    res.status(201).json({event})
  } catch(error){ next(error) }
})

app.put('/api/admin/events/:id',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const input=adminEventSchema.parse(req.body)
    if (!await validateAdminEventImage(input.cover)) return res.status(400).json({error:'Uploaded event image was not found'})
    const current=await Event.findById(req.params.id)
    if (!current) return res.status(404).json({error:'Event not found'})
    const event=await Event.findOneAndUpdate(
      {_id:current._id,updatedAt:current.updatedAt},
      {$set:{
        ...adminEventFields(input),
        priceVerifiedAt:current.priceStatus===input.priceStatus&&current.priceEvidence===input.priceEvidence
          ?current.priceVerifiedAt
          :input.priceStatus==='unverified'?null:new Date(),
      }},
      {returnDocument:'after',runValidators:true},
    )
    if (!event) return res.status(409).json({error:'Event changed while it was being edited; reload and try again'})
    if (current.cover!==event.cover) await removeEventImageIfUnused(current.cover)
    if (event.status==='approved'&&event.priceStatus==='verified_free'&&(current.status!=='approved'||current.priceStatus!=='verified_free')) {
      await notifyMatchingUsers({_id:event.id,title:event.title,category:event.category,startAt:event.startAt})
    }
    res.json({event})
  } catch(error){ next(error) }
})

app.patch('/api/admin/events/:id/state',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const input=z.object({
      state:z.enum(['draft','published','scheduled']),
      publishAt:z.coerce.date().optional(),
    }).strict().superRefine((state,context)=>{
      if (state.state==='scheduled'&&!state.publishAt) context.addIssue({code:'custom',path:['publishAt'],message:'Choose when the event should be published'})
      if (state.publishAt&&state.publishAt<=new Date()) context.addIssue({code:'custom',path:['publishAt'],message:'Publish time must be in the future'})
    }).parse(req.body)
    const current=await Event.findById(req.params.id)
    if (!current) return res.status(404).json({error:'Event not found'})
    if (input.state!=='draft'&&current.startAt<=new Date()) return res.status(400).json({error:'Past events cannot be published'})
    if (input.state==='scheduled'&&input.publishAt&&input.publishAt>=current.startAt) return res.status(400).json({error:'Publish time must be before the event starts'})
    const event=await Event.findOneAndUpdate(
      {_id:current._id,updatedAt:current.updatedAt},
      {$set:{
        status:input.state==='published'?'approved':input.state,
        publishAt:input.state==='scheduled'?input.publishAt:null,
      }},
      {returnDocument:'after',runValidators:true},
    )
    if (!event) return res.status(409).json({error:'Event changed while its status was being updated'})
    if (event.status==='approved'&&event.priceStatus==='verified_free'&&current.status!=='approved') {
      await notifyMatchingUsers({_id:event.id,title:event.title,category:event.category,startAt:event.startAt})
    }
    res.json({event})
  } catch(error){ next(error) }
})

app.delete('/api/admin/events/:id',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const event=await Event.findByIdAndDelete(req.params.id)
    if (!event) return res.status(404).json({error:'Event not found'})
    await Promise.all([
      Registration.deleteMany({event:event._id}),
      User.updateMany({savedEvents:event._id},{$pull:{savedEvents:event._id}}),
    ])
    await removeEventImageIfUnused(event.cover)
    res.json({deleted:true})
  } catch(error){ next(error) }
})

app.post('/api/admin/event-images',auth('admin'),databaseRequired,eventImageUpload.single('image'),async(req,res,next)=>{
  try {
    const file=req.file
    if (!file) return res.status(400).json({error:'Choose a JPEG, PNG, WebP, or GIF image (maximum 5 MB)'})
    if (!imageHasValidSignature(file)) return res.status(400).json({error:'Image content does not match its file type'})
    const image=await EventImage.create({
      contentType:file.mimetype,
      data:file.buffer,
      uploadedBy:(req as AuthenticatedRequest).userId,
    })
    res.status(201).json({url:`/api/event-images/${image.id}`})
  } catch(error){ next(error) }
})

app.post('/api/organizer/event-images',auth('organizer'),databaseRequired,eventImageUpload.single('image'),async(req,res,next)=>{
  try {
    const file=req.file
    if (!file) return res.status(400).json({error:'Choose a JPEG, PNG, WebP, or GIF image (maximum 5 MB)'})
    if (!imageHasValidSignature(file)) return res.status(400).json({error:'Image content does not match its file type'})
    const image=await EventImage.create({
      contentType:file.mimetype,
      data:file.buffer,
      uploadedBy:(req as AuthenticatedRequest).userId,
    })
    res.status(201).json({url:`/api/event-images/${image.id}`})
  } catch(error){ next(error) }
})

app.delete('/api/organizer/event-images/:id',auth('organizer'),databaseRequired,async(req,res,next)=>{
  try {
    const imageUrl=`/api/event-images/${req.params.id}`
    if (await Event.exists({cover:imageUrl})) return res.status(409).json({error:'Image is still used by a workshop'})
    const result=await EventImage.deleteOne({_id:req.params.id,uploadedBy:(req as AuthenticatedRequest).userId})
    if (!result.deletedCount) return res.status(404).json({error:'Workshop image not found'})
    res.json({deleted:true})
  } catch(error){ next(error) }
})

app.delete('/api/admin/event-images/:id',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const imageUrl=`/api/event-images/${req.params.id}`
    if (await Event.exists({cover:imageUrl})) return res.status(409).json({error:'Image is still used by an event'})
    const result=await EventImage.deleteOne({_id:req.params.id})
    if (!result.deletedCount) return res.status(404).json({error:'Event image not found'})
    res.json({deleted:true})
  } catch(error){ next(error) }
})

app.get('/api/admin/sources',auth('admin'),databaseRequired,async(_req,res,next)=>{
  try {
    const sources=await EventSource.find({deletedAt:{$exists:false}}).sort({createdAt:-1}).lean()
    const syncLogs=await SyncLog.find({sourceId:{$in:sources.map(source=>source._id)}}).sort({startedAt:-1}).limit(500).lean()
    const latestById=new Map<string,typeof syncLogs[number]>()
    for (const log of syncLogs) {
      if (log.sourceId && !latestById.has(String(log.sourceId))) latestById.set(String(log.sourceId),log)
    }
    res.json({sources:sources.map(source=>({
      ...source,
      latestSync:latestById.get(String(source._id))??null,
    }))})
  } catch(error){ next(error) }
})

app.post('/api/admin/sources',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const source=await EventSource.create(feedSourceSchema.parse(req.body))
    res.status(201).json({source})
  } catch(error){ next(error) }
})

app.post('/api/admin/sources/:id/test',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const source=await EventSource.findOne({_id:req.params.id,deletedAt:{$exists:false}})
    if (!source) return res.status(404).json({error:'Event source not found'})
    const feed:FeedConfig={
      id:String(source._id),name:source.name,url:source.url,country:source.country,region:source.region,
      continent:source.continent,timeZone:source.timeZone,organizer:source.organizer,
      category:source.category,onlineOnly:source.onlineOnly,
    }
    try {
      const events=await fetchFeedEvents(feed)
      const counts={events:events.length,verifiedFree:events.filter(event=>event.priceStatus==='verified_free').length,
        unverified:events.filter(event=>event.priceStatus==='unverified').length,paid:events.filter(event=>event.priceStatus==='paid').length}
      source.lastTestAt=new Date()
      source.lastTestStatus='succeeded'
      source.lastTestError=undefined
      await source.save()
      return res.json({status:'succeeded',...counts,preview:events.slice(0,3).map(event=>({title:event.title,startAt:event.startAt,priceStatus:event.priceStatus}))})
    } catch(error) {
      source.lastTestAt=new Date()
      source.lastTestStatus='failed'
      source.lastTestError=error instanceof Error?error.message:String(error)
      await source.save()
      return res.status(502).json({status:'failed',error:source.lastTestError})
    }
  } catch(error){ next(error) }
})

app.post('/api/admin/sources/:id/sync',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const source=await EventSource.findOne({_id:req.params.id,enabled:true,deletedAt:{$exists:false}}).select('_id')
    if (!source) return res.status(404).json({error:'Enabled event source not found'})
    if (!backgroundJobs) return res.status(503).json({error:'Background worker has not started'})
    const result=await backgroundJobs.enqueue('sync-feeds',{sourceId:String(source._id)})
    res.status(202).json({status:'queued',...result})
  } catch(error){ next(error) }
})

app.patch('/api/admin/sources/:id',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const body=feedSourceSchema.partial().parse(req.body)
    if (!Object.keys(body).length) return res.status(400).json({error:'At least one source field is required'})
    const source=await EventSource.findOneAndUpdate(
      {_id:req.params.id,deletedAt:{$exists:false}},
      {$set:body},
      {returnDocument:'after',runValidators:true},
    )
    if (!source) return res.status(404).json({error:'Event source not found'})
    res.json({source})
  } catch(error){ next(error) }
})

app.delete('/api/admin/sources/:id',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const source=await EventSource.findOneAndUpdate(
      {_id:req.params.id,deletedAt:{$exists:false}},
      {$set:{enabled:false,deletedAt:new Date()}},
      {returnDocument:'after'},
    )
    if (!source) return res.status(404).json({error:'Event source not found'})
    await Event.updateMany({sourceId:source._id,status:'approved'},{$set:{status:'rejected'}})
    res.json({deleted:true})
  } catch(error){ next(error) }
})

app.get('/api/admin/stats',auth('admin'),databaseRequired,async (_req,res,next)=>{
  try {
    const [events,activeWorkshops,pendingWorkshops,approvedWorkshops,rejectedWorkshops,draftWorkshops,users,organizers,learners,priceStatuses,countries,continents,categories,sources,duplicates,expired,failedSyncs]=await Promise.all([
      Event.countDocuments(),
      Event.countDocuments({status:'approved',online:true,startAt:{$gte:new Date()}}),
      Event.countDocuments({status:'pending'}),
      Event.countDocuments({status:'approved'}),
      Event.countDocuments({status:'rejected'}),
      Event.countDocuments({status:'draft'}),
      User.countDocuments(),
      User.countDocuments({role:'organizer'}),
      User.countDocuments({role:{$in:['learner','user']}}),
      Event.aggregate([{$group:{_id:'$priceStatus',count:{$sum:1}}}]),
      Event.aggregate([{$group:{_id:'$organizerCountry',count:{$sum:1}}},{$sort:{count:-1}},{$limit:30}]),
      Event.aggregate([{$group:{_id:'$continent',count:{$sum:1}}},{$sort:{count:-1}}]),
      Event.aggregate([{$group:{_id:'$category',count:{$sum:1}}},{$sort:{count:-1}},{$limit:30}]),
      SyncLog.aggregate([{$sort:{startedAt:-1}},{$group:{_id:'$sourceName',status:{$first:'$status'},completedAt:{$first:'$completedAt'},error:{$first:'$error'}}}]),
      SyncLog.aggregate([{$group:{_id:null,count:{$sum:'$duplicates'}}}]),
      Event.countDocuments({status:'expired'}),
      SyncLog.countDocuments({status:'failed'}),
    ])
    res.json({events,activeWorkshops,pendingWorkshops,approvedWorkshops,rejectedWorkshops,draftWorkshops,users,organizers,learners,priceStatuses,countries,continents,categories,sources,duplicates:duplicates[0]?.count??0,expired,failedSyncs})
  } catch(error){ next(error) }
})

app.get('/api/admin/users',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const search=typeof req.query.search==='string'?req.query.search.trim().slice(0,100):''
    const filter:Record<string,unknown>={}
    if (typeof req.query.role==='string'&&['learner','organizer','admin'].includes(req.query.role)) filter.role=req.query.role
    if (search) {
      const regex=new RegExp(escapedRegex(search),'i')
      filter.$or=[{name:regex},{email:regex}]
    }
    const users=await User.find(filter).select('name email role isActive createdAt').sort({createdAt:-1}).limit(100).lean()
    res.json({users})
  } catch(error){ next(error) }
})

app.patch('/api/admin/users/:id/role',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const body=z.object({role:z.enum(['learner','organizer','admin'])}).strict().parse(req.body)
    if (req.params.id===(req as AuthenticatedRequest).userId) return res.status(400).json({error:'You cannot change your own role'})
    if (body.role==='admin') {
      const target=await User.findById(req.params.id).select('email').lean()
      if (!target) return res.status(404).json({error:'User not found'})
      if (target.email.toLowerCase()!==primaryAdminEmail) return res.status(403).json({error:'Only the configured administrator account can have admin access'})
    }
    const user=await User.findByIdAndUpdate(req.params.id,{$set:{role:body.role}},{returnDocument:'after',runValidators:true})
      .select('name email role isActive createdAt')
    if (!user) return res.status(404).json({error:'User not found'})
    res.json({user})
  } catch(error){ next(error) }
})

const categoryInputSchema=z.object({
  name:z.string().trim().min(2).max(80),
  description:z.string().trim().max(500).optional(),
  icon:z.string().trim().max(80).optional(),
  active:z.boolean().default(true),
  sortOrder:z.number().int().min(0).max(1000).default(0),
}).strict()

function categorySlug(name:string) {
  return name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
}

app.get('/api/admin/categories',auth('admin'),databaseRequired,async(_req,res,next)=>{
  try {
    const categories=await Category.find().sort({sortOrder:1,name:1}).lean()
    res.json({categories})
  } catch(error){ next(error) }
})

app.post('/api/admin/categories',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const body=categoryInputSchema.parse(req.body)
    const category=await Category.create({...body,slug:categorySlug(body.name)})
    res.status(201).json({category})
  } catch(error){ next(error) }
})

app.put('/api/admin/categories/:id',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const body=categoryInputSchema.parse(req.body)
    const category=await Category.findByIdAndUpdate(req.params.id,{...body,slug:categorySlug(body.name)},{returnDocument:'after',runValidators:true})
    if (!category) return res.status(404).json({error:'Category not found'})
    res.json({category})
  } catch(error){ next(error) }
})

app.delete('/api/admin/categories/:id',auth('admin'),databaseRequired,async(req,res,next)=>{
  try {
    const category=await Category.findById(req.params.id)
    if (!category) return res.status(404).json({error:'Category not found'})
    if (await Event.exists({category:category.name})) {
      category.active=false
      await category.save()
      return res.json({category,archived:true})
    }
    await category.deleteOne()
    res.json({deleted:true})
  } catch(error){ next(error) }
})

app.post('/api/admin/sync',auth('admin'),databaseRequired,async (_req,res,next)=>{
  try {
    if (!backgroundJobs) return res.status(503).json({error:'Background worker has not started'})
    const result=await backgroundJobs.enqueue('sync-feeds',{requestedBy:'admin'})
    res.status(202).json({status:result.mode==='redis-bullmq'?'queued':'running',...result})
  } catch(error){ next(error) }
})

app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  if (error instanceof multer.MulterError) return res.status(400).json({error:error.code==='LIMIT_FILE_SIZE'?'Event image exceeds the 5 MB limit':'Invalid image upload'})
  if (error instanceof z.ZodError) return res.status(400).json({error:'Invalid request',details:error.issues})
  if (error instanceof mongoose.Error.CastError) return res.status(400).json({error:'Invalid identifier'})
  if (error && typeof error==='object' && 'code' in error && error.code===11000) return res.status(409).json({error:'Duplicate event or account'})
  console.error(error)
  res.status(500).json({error:'Internal server error'})
})

let indexesInitializing=false
let backgroundInitializing=false

async function initializeModels() {
  if (indexesInitializing || mongoIndexStatus==='ready') return
  indexesInitializing=true
  mongoIndexStatus='initializing'
  try {
    await Promise.all([
      User.init(),Event.init(),EventImage.init(),Registration.init(),SyncLog.init(),
      EventSource.init(),Notification.init(),UserPreference.init(),Category.init(),NewsletterSubscriber.init(),
    ])
    await User.updateMany({role:'admin',email:{$ne:primaryAdminEmail}},{$set:{role:'learner'}})
    let primaryAdmin=await User.findOne({email:primaryAdminEmail})
    if (!primaryAdmin&&adminBootstrapPassword) {
      primaryAdmin=await User.create({
        name:process.env.ADMIN_NAME?.trim()||'Online Workshop Admin',
        email:primaryAdminEmail,
        role:'admin',
        passwordHash:await bcrypt.hash(adminBootstrapPassword,12),
      })
      console.info('Created the configured admin account from ADMIN_BOOTSTRAP_PASSWORD')
    } else if (!primaryAdmin) {
      console.error('Configured admin account does not exist; set ADMIN_BOOTSTRAP_PASSWORD for one-time creation')
    }
    if (primaryAdmin) {
      const adminUpdate:Record<string,unknown>={role:'admin'}
      if (resetAdminPasswordOnStart&&adminBootstrapPassword) {
        adminUpdate.passwordHash=await bcrypt.hash(adminBootstrapPassword,12)
      }
      await User.updateOne({_id:primaryAdmin._id},{$set:adminUpdate})
      if (resetAdminPasswordOnStart) console.info('Reset the configured admin password from ADMIN_BOOTSTRAP_PASSWORD')
      await UserPreference.updateOne({user:primaryAdmin._id},{$setOnInsert:{user:primaryAdmin._id}},{upsert:true})
    }
    const launchCategories=[
      {name:'Artificial Intelligence',description:'AI, machine learning, and applied intelligent systems.',icon:'brain',sortOrder:1},
      {name:'Digital Marketing',description:'Content, growth, analytics, and modern marketing skills.',icon:'megaphone',sortOrder:2},
      {name:'Sales',description:'Sales strategy, customer success, and practical selling skills.',icon:'briefcase',sortOrder:3},
      {name:'UI/UX Design',description:'Product design, user research, and interface craft.',icon:'palette',sortOrder:4},
      {name:'Data Science',description:'Data analysis, visualization, and applied statistics.',icon:'chart',sortOrder:5},
      {name:'Startups',description:'Entrepreneurship, product building, and early-stage growth.',icon:'rocket',sortOrder:6},
      {name:'Career Development',description:'Career skills, leadership, and professional growth.',icon:'graduation-cap',sortOrder:7},
      {name:'Agritech',description:'Technology and innovation across agriculture and food systems.',icon:'leaf',sortOrder:8},
    ]
    await Promise.all(launchCategories.map(category=>Category.updateOne(
      {name:category.name},{$setOnInsert:{...category,slug:categorySlug(category.name),active:true}},{upsert:true},
    )))
    mongoIndexStatus='ready'
    console.info('MongoDB connected; model indexes are ready')
  } catch(error) {
    mongoIndexStatus='failed'
    console.error('MongoDB connected, but one or more model indexes failed to initialize',error)
  } finally { indexesInitializing=false }
}

async function initializeBackgroundJobs() {
  if (backgroundInitializing || backgroundJobs || mongoIndexStatus!=='ready') return
  backgroundInitializing=true
  const intervalMinutes=Math.min(7*24*60,Math.max(15,Number(process.env.SYNC_INTERVAL_MINUTES)||60))
  const pricingIntervalMinutes=Math.min(30*24*60,Math.max(15,Number(process.env.PRICING_RECHECK_INTERVAL_MINUTES)||1440))
  const handlers:Record<ScheduledJob,(job?:{data?:Record<string,unknown>})=>Promise<void>>={
    'sync-feeds':job=>syncConfiguredFeeds(job),
    'expire-events':()=>expireEvents(),
    'send-reminders':()=>sendReminders(),
    'refresh-pricing':()=>syncConfiguredFeeds(),
    'publish-scheduled-events':()=>publishScheduledEvents(),
  }
  try {
    backgroundJobs=new BackgroundJobs({redisUrl:process.env.REDIS_URL,intervalMinutes,pricingIntervalMinutes,handlers})
    await backgroundJobs.start()
  } catch(error) {
    console.error('Background scheduler failed to initialize',error)
    backgroundJobs=undefined
  } finally { backgroundInitializing=false }
}

const port=Number(process.env.PORT)||3001
app.listen(port,()=>console.log(`onlineworkshop.in API listening on http://localhost:${port}`))
startMongoConnection({initializeModels,initializeBackgroundJobs})
