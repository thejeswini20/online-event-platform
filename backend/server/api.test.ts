import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import { Category, Event, EventImage, NewsletterSubscriber, User, UserPreference } from './models.js'
import { publishDueEvents } from './services/event-publishing.js'

const apiBase=process.env.BACKEND_URL||'http://localhost:3001'

test('HTTP registration, cookie session, role guard, logout, and event discovery',async t=>{
  if (!process.env.MONGODB_URI) {t.skip('Set MONGODB_URI to run the API integration test');return}
  let health:Response
  try { health=await fetch(`${apiBase}/api/health`) }
  catch { t.skip('Start the API before running npm run test:api');return }
  const healthBody=await health.json() as {mongodb?:{status?:string}}
  if (healthBody.mongodb?.status!=='connected') {t.skip('MongoDB is not connected to the running API');return}

  const root=await fetch(`${apiBase}/`)
  assert.equal(root.status,200)
  assert.deepEqual(await root.json(),{
    service:'onlineworkshop.in API',
    status:'running',
    health:'/api/health',
  })

  const frontendOrigin=new URL(process.env.CLIENT_URL||process.env.FRONTEND_URL||'http://localhost:5173').origin
  const corsPreflight=await fetch(`${apiBase}/api/auth/login`,{
    method:'OPTIONS',
    headers:{
      origin:frontendOrigin,
      'access-control-request-method':'POST',
      'access-control-request-headers':'content-type',
    },
  })
  assert.equal(corsPreflight.status,204)
  assert.equal(corsPreflight.headers.get('access-control-allow-origin'),frontendOrigin)
  assert.equal(corsPreflight.headers.get('access-control-allow-credentials'),'true')
  const rejectedOrigin=await fetch(`${apiBase}/api/categories`,{headers:{origin:'https://untrusted-origin.example'}})
  assert.equal(rejectedOrigin.status,403)

  try { await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:3000}) }
  catch(error) {
    t.skip(`MongoDB integration service is unavailable: ${error instanceof Error?error.message:'connection failed'}`)
    return
  }

  const email=`api-test-${randomBytes(8).toString('hex')}@example.test`
  const organizerEmail=`api-organizer-${randomBytes(8).toString('hex')}@example.test`
  const newsletterEmail=`newsletter-${randomBytes(8).toString('hex')}@example.test`
  const sortTag=randomBytes(8).toString('hex')
  const submissionUrl=`https://events.example.test/api-submission-${sortTag}`
  const eventUrls=[
    submissionUrl,
    `https://events.example.test/api-sort-${sortTag}-older`,
    `https://events.example.test/api-sort-${sortTag}-newer`,
    `https://events.example.test/api-admin-event-${sortTag}`,
    `https://events.example.test/api-duplicate-a-${sortTag}`,
    `https://events.example.test/api-duplicate-b-${sortTag}`,
  ]
  let cookie=''
  let learnerCookie=''
  let organizerCookie=''
  try {
    const registration=await fetch(`${apiBase}/api/auth/register`,{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({name:'API Test User',email,password:'integration-test-password'}),
    })
    assert.equal(registration.status,201)
    const created=await registration.json() as {user:{email:string;role:string}}
    assert.equal(created.user.email,email)
    assert.equal(created.user.role,'learner')
    const setCookie=registration.headers.get('set-cookie')
    assert.ok(setCookie?.includes('HttpOnly'))
    cookie=setCookie!.split(';')[0]
    learnerCookie=cookie

    const caseInsensitiveLogin=await fetch(`${apiBase}/api/auth/login`,{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({email:email.toUpperCase(),password:'integration-test-password'}),
    })
    assert.equal(caseInsensitiveLogin.status,200)
    assert.equal(((await caseInsensitiveLogin.json()) as {user:{email:string}}).user.email,email)

    const session=await fetch(`${apiBase}/api/auth/me`,{headers:{cookie}})
    assert.equal(session.status,200)
    const sessionBody=await session.json() as {user:{email:string}}
    assert.equal(sessionBody.user.email,email)
    const categories=await fetch(`${apiBase}/api/categories`)
    assert.equal(categories.status,200)
    assert.ok(((await categories.json()) as {categories:{name:string}[]}).categories.some(item=>item.name==='Artificial Intelligence'))
    const newsletterResponse=await fetch(`${apiBase}/api/newsletter`,{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({email:newsletterEmail}),
    })
    assert.equal(newsletterResponse.status,202)
    assert.match(((await newsletterResponse.json()) as {message:string}).message,/delivery will begin when a newsletter provider is configured/i)
    assert.ok(await NewsletterSubscriber.exists({email:newsletterEmail}))

    const organizerRegistration=await fetch(`${apiBase}/api/auth/register`,{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({name:'API Test Organiser',email:organizerEmail,password:'integration-test-password',role:'organizer'}),
    })
    assert.equal(organizerRegistration.status,201)
    assert.equal(((await organizerRegistration.json()) as {user:{role:string}}).user.role,'organizer')
    organizerCookie=organizerRegistration.headers.get('set-cookie')!.split(';')[0]
    const organizerWorkshops=await fetch(`${apiBase}/api/organizer/workshops`,{headers:{cookie:organizerCookie}})
    assert.equal(organizerWorkshops.status,200)
    const forbiddenOrganizerAccess=await fetch(`${apiBase}/api/organizer/workshops`,{headers:{cookie:learnerCookie}})
    assert.equal(forbiddenOrganizerAccess.status,403)
    const organizerImageForm=new FormData()
    organizerImageForm.append('image',new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'}),'organizer.png')
    const organizerImageUpload=await fetch(`${apiBase}/api/organizer/event-images`,{method:'POST',headers:{cookie:organizerCookie},body:organizerImageForm})
    assert.equal(organizerImageUpload.status,201)
    const organizerImageUrl=((await organizerImageUpload.json()) as {url:string}).url
    assert.equal((await fetch(`${apiBase}${organizerImageUrl}`,{headers:{cookie:organizerCookie}})).status,200)
    assert.equal((await fetch(`${apiBase}${organizerImageUrl}`,{headers:{cookie:learnerCookie}})).status,404)
    const unauthorizedImageDelete=await fetch(`${apiBase}${organizerImageUrl.replace('/api/event-images/','/api/organizer/event-images/')}`,{method:'DELETE',headers:{cookie:learnerCookie}})
    assert.equal(unauthorizedImageDelete.status,403)
    const organizerImageDelete=await fetch(`${apiBase}${organizerImageUrl.replace('/api/event-images/','/api/organizer/event-images/')}`,{method:'DELETE',headers:{cookie:organizerCookie}})
    assert.equal(organizerImageDelete.status,200)

    const forbidden=await fetch(`${apiBase}/api/admin/sources`,{headers:{cookie}})
    assert.equal(forbidden.status,403)
    const forbiddenReview=await fetch(`${apiBase}/api/admin/events/pending`,{headers:{cookie}})
    assert.equal(forbiddenReview.status,403)

    const category=`API submission ${sortTag}`
    const submissionPayload={
      title:'Community submission API test',
      description:'Must remain private until reviewed.',
      organizer:'Submission test organizer',
      organizerCountry:'Test country',
      continent:'Europe',
      category,
      startAt:new Date(Date.now()+48*60*60*1000).toISOString(),
      timeZone:'Europe/Berlin',
      online:true,
      registrationUrl:'https://events.example.test/register',
      sourceName:'Submission test source',
      sourceUrl:submissionUrl,
    }
    const learnerSubmission=await fetch(`${apiBase}/api/events`,{
      method:'POST',headers:{'content-type':'application/json',cookie:learnerCookie},
      body:JSON.stringify(submissionPayload),
    })
    assert.equal(learnerSubmission.status,403)
    const pastSubmission=await fetch(`${apiBase}/api/events`,{
      method:'POST',headers:{'content-type':'application/json',cookie:organizerCookie},
      body:JSON.stringify({...submissionPayload,startAt:new Date(Date.now()-60_000).toISOString()}),
    })
    assert.equal(pastSubmission.status,400)
    const submissionResponse=await fetch(`${apiBase}/api/events`,{
      method:'POST',headers:{'content-type':'application/json',cookie:organizerCookie},
      body:JSON.stringify(submissionPayload),
    })
    assert.equal(submissionResponse.status,201)
    const submissionBody=await submissionResponse.json() as {event:{_id:string;status:string;priceStatus:string;submittedBy:string}}
    assert.equal(submissionBody.event.status,'pending')
    assert.equal(submissionBody.event.priceStatus,'unverified')
    assert.ok(submissionBody.event.submittedBy)
    const hidden=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(category)}`)
    assert.deepEqual((await hidden.json() as {events:unknown[]}).events,[])

    const organizerEventUrl=`https://events.example.test/api-organizer-${sortTag}`
    const organizerSubmission=await fetch(`${apiBase}/api/events`,{
      method:'POST',headers:{'content-type':'application/json',cookie:organizerCookie},
      body:JSON.stringify({...submissionPayload,title:'Organiser-owned workshop',sourceUrl:organizerEventUrl}),
    })
    assert.equal(organizerSubmission.status,201)
    const organizerEvent=(await organizerSubmission.json() as {event:{_id:string;status:string}}).event
    const nonOwnerEdit=await fetch(`${apiBase}/api/organizer/workshops/${organizerEvent._id}`,{
      method:'PUT',headers:{'content-type':'application/json',cookie:learnerCookie},
      body:JSON.stringify({}),
    })
    assert.equal(nonOwnerEdit.status,403)
    const ownerEdit=await fetch(`${apiBase}/api/organizer/workshops/${organizerEvent._id}`,{
      method:'PUT',headers:{'content-type':'application/json',cookie:organizerCookie},
      body:JSON.stringify({
        title:'Organiser-owned workshop updated',description:'Updated by its owner.',
        organizer:'Submission test organizer',organizerCountry:'Test country',continent:'Europe',
        category, startAt:new Date(Date.now()+72*60*60*1000).toISOString(),
        timeZone:'Europe/Berlin',registrationUrl:'https://events.example.test/register',
        sourceName:'Submission test source',sourceUrl:organizerEventUrl,
        priceStatus:'unverified',difficulty:'Beginner',whatYouLearn:[],prerequisites:[],
      }),
    })
    assert.equal(ownerEdit.status,200)
    assert.equal(((await ownerEdit.json()) as {event:{status:string;title:string}}).event.status,'pending')

    await User.updateOne({email},{$set:{role:'admin'}})
    const adminLogin=await fetch(`${apiBase}/api/auth/login`,{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({email,password:'integration-test-password'}),
    })
    assert.equal(adminLogin.status,200)
    cookie=adminLogin.headers.get('set-cookie')!.split(';')[0]
    const adminUsers=await fetch(`${apiBase}/api/admin/users`,{headers:{cookie}})
    assert.equal(adminUsers.status,200)
    assert.ok(((await adminUsers.json()) as {users:{email:string}[]}).users.some(user=>user.email===organizerEmail))
    const organizerUser=await User.findOne({email:organizerEmail}).select('_id').lean()
    assert.ok(organizerUser)
    const forbiddenAdminGrant=await fetch(`${apiBase}/api/admin/users/${organizerUser._id}/role`,{
      method:'PATCH',headers:{'content-type':'application/json',cookie},
      body:JSON.stringify({role:'admin'}),
    })
    assert.equal(forbiddenAdminGrant.status,403)
    const adminCategories=await fetch(`${apiBase}/api/admin/categories`,{headers:{cookie}})
    assert.equal(adminCategories.status,200)
    const managedCategoryName=`API category ${sortTag}`
    const createdCategory=await fetch(`${apiBase}/api/admin/categories`,{
      method:'POST',headers:{'content-type':'application/json',cookie},
      body:JSON.stringify({name:managedCategoryName,description:'Created by the API test.',active:true,sortOrder:99}),
    })
    assert.equal(createdCategory.status,201)
    const categoryId=((await createdCategory.json()) as {category:{_id:string}}).category._id
    const publicCategories=await fetch(`${apiBase}/api/categories`)
    assert.ok(((await publicCategories.json()) as {categories:{name:string}[]}).categories.some(item=>item.name===managedCategoryName))
    const removedCategory=await fetch(`${apiBase}/api/admin/categories/${categoryId}`,{method:'DELETE',headers:{cookie}})
    assert.equal(removedCategory.status,200)
    const pending=await fetch(`${apiBase}/api/admin/events/pending`,{headers:{cookie}})
    assert.equal(pending.status,200)
    assert.ok(((await pending.json()) as {events:{_id:string}[]}).events.some(event=>event._id===submissionBody.event._id))
    const missingEvidence=await fetch(`${apiBase}/api/admin/events/${submissionBody.event._id}/review`,{
      method:'PATCH',headers:{'content-type':'application/json',cookie},
      body:JSON.stringify({decision:'approve',priceStatus:'verified_free'}),
    })
    assert.equal(missingEvidence.status,400)
    const approved=await fetch(`${apiBase}/api/admin/events/${submissionBody.event._id}/review`,{
      method:'PATCH',headers:{'content-type':'application/json',cookie},
      body:JSON.stringify({decision:'approve',priceStatus:'verified_free',priceEvidence:'Official registration page explicitly confirms $0 admission.'}),
    })
    assert.equal(approved.status,200)
    const approvedEvent=(await approved.json() as {event:{status:string;priceStatus:string;priceEvidenceSource:string;priceVerifiedAt:string}}).event
    assert.equal(approvedEvent.status,'approved')
    assert.equal(approvedEvent.priceStatus,'verified_free')
    assert.equal(approvedEvent.priceEvidenceSource,submissionUrl)
    assert.ok(approvedEvent.priceVerifiedAt)
    const published=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(category)}`)
    assert.equal(published.status,200)
    assert.equal(((await published.json()) as {events:{_id:string}[]}).events[0]?._id,submissionBody.event._id)

    const imageForm=new FormData()
    imageForm.append('image',new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'}),'test.png')
    const imageResponse=await fetch(`${apiBase}/api/admin/event-images`,{method:'POST',headers:{cookie},body:imageForm})
    assert.equal(imageResponse.status,201)
    const uploadedImage=(await imageResponse.json() as {url:string}).url
    const imageFetch=await fetch(`${apiBase}${uploadedImage}`)
    assert.equal(imageFetch.status,404)
    const adminImageFetch=await fetch(`${apiBase}${uploadedImage}`,{headers:{cookie}})
    assert.equal(adminImageFetch.status,200)
    assert.match(adminImageFetch.headers.get('content-type')||'',/image\/png/)

    const adminCategory=`Admin workflow ${sortTag}`
    const eventStart=new Date(Date.now()+7*24*60*60*1000).toISOString()
    const managedEvent={
      title:'Admin workflow API event',
      description:'Created by the event management integration test.',
      organizer:'Admin API test organizer',
      organizerCountry:'Test country',
      continent:'Europe',
      participantCountries:[],
      participantScope:'unspecified',
      category:adminCategory,
      startAt:eventStart,
      timeZone:'Europe/Berlin',
      registrationUrl:'https://events.example.test/admin-register',
      cover:uploadedImage,
      priceStatus:'verified_free',
      priceEvidence:'Official event page confirms free registration.',
      sourceName:'Admin API test organizer',
      sourceUrl:eventUrls[3],
      speakers:[{name:'Test speaker',role:'Researcher',bio:'A short speaker bio.'}],
      agenda:[{time:'10:00',title:'Opening session',description:'Test agenda detail.'}],
      certificateAvailable:true,
      trending:true,
      state:'draft',
    }
    const createdAdminEvent=await fetch(`${apiBase}/api/admin/events`,{
      method:'POST',headers:{'content-type':'application/json',cookie},body:JSON.stringify(managedEvent),
    })
    assert.equal(createdAdminEvent.status,201)
    const adminEvent=(await createdAdminEvent.json() as {event:{_id:string;status:string;publishAt?:string;trending:boolean}}).event
    assert.equal(adminEvent.status,'draft')
    assert.equal(adminEvent.trending,true)
    const privateDraftImage=await fetch(`${apiBase}${uploadedImage}`)
    assert.equal(privateDraftImage.status,404)
    const adminDraftImage=await fetch(`${apiBase}${uploadedImage}`,{headers:{cookie}})
    assert.equal(adminDraftImage.status,200)
    const notPublicYet=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(adminCategory)}`)
    assert.deepEqual((await notPublicYet.json() as {events:unknown[]}).events,[])
    const adminDrafts=await fetch(`${apiBase}/api/admin/events?status=draft&search=${encodeURIComponent('Admin workflow API')}`,{headers:{cookie}})
    assert.equal(adminDrafts.status,200)
    assert.ok(((await adminDrafts.json()) as {events:{_id:string}[]}).events.some(event=>event._id===adminEvent._id))

    const publishedAdminEvent=await fetch(`${apiBase}/api/admin/events/${adminEvent._id}`,{
      method:'PUT',headers:{'content-type':'application/json',cookie},
      body:JSON.stringify({...managedEvent,state:'published',description:'Published through the admin event manager.'}),
    })
    assert.equal(publishedAdminEvent.status,200)
    const publicPublishedImage=await fetch(`${apiBase}${uploadedImage}`)
    assert.equal(publicPublishedImage.status,200)
    const publicAdminEvents=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(adminCategory)}`)
    assert.ok(((await publicAdminEvents.json()) as {events:{_id:string}[]}).events.some(event=>event._id===adminEvent._id))
    const trendingEvents=await fetch(`${apiBase}/api/events?trending=true&category=${encodeURIComponent(adminCategory)}`)
    assert.ok(((await trendingEvents.json()) as {events:{_id:string}[]}).events.some(event=>event._id===adminEvent._id))
    const adminEventDetails=await fetch(`${apiBase}/api/events/${adminEvent._id}`)
    assert.equal(adminEventDetails.status,200)
    const adminDetail=(await adminEventDetails.json() as {event:{speakers:{name:string}[];agenda:{title:string}[];viewCount:number}}).event
    assert.equal(adminDetail.speakers[0]?.name,'Test speaker')
    assert.equal(adminDetail.agenda[0]?.title,'Opening session')
    assert.equal(adminDetail.viewCount,1)
    const adminAnalytics=await fetch(`${apiBase}/api/admin/events?status=published`,{headers:{cookie}})
    const analyticsEvent=((await adminAnalytics.json()) as {events:{_id:string;analytics:{views:number}}[]}).events.find(event=>event._id===adminEvent._id)
    assert.equal(analyticsEvent?.analytics.views,1)
    const adminStatsResponse=await fetch(`${apiBase}/api/admin/stats`,{headers:{cookie}})
    const adminStats=await adminStatsResponse.json() as {activeWorkshops:number;expired:number}
    assert.ok(adminStats.activeWorkshops>=1)
    assert.ok(Number.isInteger(adminStats.expired))

    const unpublished=await fetch(`${apiBase}/api/admin/events/${adminEvent._id}/state`,{
      method:'PATCH',headers:{'content-type':'application/json',cookie},body:JSON.stringify({state:'draft'}),
    })
    assert.equal(unpublished.status,200)
    const hiddenUnpublishedImage=await fetch(`${apiBase}${uploadedImage}`)
    assert.equal(hiddenUnpublishedImage.status,404)
    const hiddenAfterUnpublish=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(adminCategory)}`)
    assert.deepEqual((await hiddenAfterUnpublish.json() as {events:unknown[]}).events,[])

    const scheduledAdminEvent=await fetch(`${apiBase}/api/admin/events/${adminEvent._id}`,{
      method:'PUT',headers:{'content-type':'application/json',cookie},
      body:JSON.stringify({...managedEvent,state:'scheduled',publishAt:new Date(Date.now()+60*60*1000).toISOString()}),
    })
    assert.equal(scheduledAdminEvent.status,200)
    assert.equal((await scheduledAdminEvent.json() as {event:{status:string}}).event.status,'scheduled')
    await Event.updateOne({_id:adminEvent._id},{$set:{publishAt:new Date(Date.now()-1000)}})
    const newlyPublished=await publishDueEvents()
    assert.ok(newlyPublished.some(event=>String(event._id)===adminEvent._id))
    assert.equal((await Event.findById(adminEvent._id).lean())?.status,'approved')
    const scheduledFreeListing=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(adminCategory)}`)
    assert.ok(((await scheduledFreeListing.json()) as {events:{_id:string}[]}).events.some(event=>event._id===adminEvent._id))
    const publishPaid=await fetch(`${apiBase}/api/admin/events/${adminEvent._id}`,{
      method:'PUT',headers:{'content-type':'application/json',cookie},
      body:JSON.stringify({...managedEvent,state:'published',priceStatus:'paid',priceEvidence:undefined}),
    })
    assert.equal(publishPaid.status,200)
    const paidPublic=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(adminCategory)}`)
    assert.ok(((await paidPublic.json()) as {events:{_id:string}[]}).events.some(event=>event._id===adminEvent._id))
    const freeOnly=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(adminCategory)}&price=free`)
    assert.deepEqual(((await freeOnly.json()) as {events:unknown[]}).events,[])
    const paidDetails=await fetch(`${apiBase}/api/events/${adminEvent._id}`)
    assert.equal(((await paidDetails.json()) as {event:{priceStatus:string}}).event.priceStatus,'paid')
    const deletedAdminEvent=await fetch(`${apiBase}/api/admin/events/${adminEvent._id}`,{method:'DELETE',headers:{cookie}})
    assert.equal(deletedAdminEvent.status,200)
    const deletedImage=await fetch(`${apiBase}${uploadedImage}`)
    assert.equal(deletedImage.status,404)

    const sortingCategory=`API sorting ${sortTag}`
    const eventBase={
      description:'Created by the API sorting integration test.',
      organizer:'API integration test',
      organizerCountry:'Test country',
      continent:'Europe',
      participantCountries:[],
      participantScope:'unspecified' as const,
      category:sortingCategory,
      timeZone:'Europe/Berlin',
      online:true,
      registrationUrl:'https://events.example.test/register',
      priceStatus:'verified_free' as const,
      priceEvidence:'Explicit zero-cost integration test metadata.',
      sourceName:'API integration test',
      status:'approved' as const,
    }
    await Event.create([
      {...eventBase,title:'API sorting older',startAt:new Date(Date.now()+48*60*60*1000),sourceUrl:eventUrls[1],createdAt:new Date(Date.now()-60_000)},
      {...eventBase,title:'API sorting newer',startAt:new Date(Date.now()+72*60*60*1000),sourceUrl:eventUrls[2],createdAt:new Date()},
    ])

    const duplicateStart=new Date(Date.now()+96*60*60*1000)
    const duplicateCategory=`API duplicates ${sortTag}`
    const duplicateRecords=await Event.create([
      {...eventBase,title:`Duplicate ${sortTag}`,organizer:'Duplicate Organizer',category:duplicateCategory,startAt:duplicateStart,sourceUrl:eventUrls[4]},
      {...eventBase,title:`duplicate ${sortTag}`,organizer:'duplicate organizer',category:duplicateCategory,startAt:duplicateStart,sourceUrl:eventUrls[5]},
    ])
    const duplicatesResponse=await fetch(`${apiBase}/api/admin/events/duplicates`,{headers:{cookie}})
    assert.equal(duplicatesResponse.status,200)
    const duplicateGroups=(await duplicatesResponse.json() as {groups:{count:number;events:{_id:string}[]}[]}).groups
    const duplicateGroup=duplicateGroups.find(group=>group.events.some(event=>event._id===String(duplicateRecords[0]._id)))
    assert.equal(duplicateGroup?.count,2)
    const removedDuplicate=await fetch(`${apiBase}/api/admin/events/${duplicateRecords[1]._id}`,{method:'DELETE',headers:{cookie}})
    assert.equal(removedDuplicate.status,200)
    const duplicatesAfterRemoval=await fetch(`${apiBase}/api/admin/events/duplicates`,{headers:{cookie}})
    assert.ok(!((await duplicatesAfterRemoval.json() as {groups:{events:{_id:string}[]}[]}).groups)
      .some(group=>group.events.some(event=>event._id===String(duplicateRecords[0]._id))))

    const events=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(sortingCategory)}`)
    assert.equal(events.status,200)
    const listing=await events.json() as {events:unknown[]}
    assert.deepEqual((listing.events as {title:string}[]).map(event=>event.title),['API sorting older','API sorting newer'])
    const newest=await fetch(`${apiBase}/api/events?category=${encodeURIComponent(sortingCategory)}&sort=newest`)
    assert.equal(newest.status,200)
    const newestListing=await newest.json() as {events:{title:string}[]}
    assert.deepEqual(newestListing.events.map(event=>event.title),['API sorting newer','API sorting older'])

    const stored=await User.findOne({email}).select('+passwordHash').lean()
    assert.ok(stored?.passwordHash)
    assert.notEqual(stored?.passwordHash,'integration-test-password')
    assert.equal(await bcrypt.compare('integration-test-password',stored?.passwordHash??''),true)

    const logout=await fetch(`${apiBase}/api/auth/logout`,{method:'POST',headers:{cookie}})
    assert.equal(logout.status,204)
    assert.match(logout.headers.get('set-cookie')??'',/eventsphere_session=.*expires=/i)
  } finally {
    await Event.deleteMany({sourceUrl:{$in:eventUrls}})
    await Event.deleteMany({sourceUrl:{$in:[`https://events.example.test/api-organizer-${sortTag}`]}})
    await Category.deleteMany({name:`API category ${sortTag}`})
    await NewsletterSubscriber.deleteOne({email:newsletterEmail})
    const user=await User.findOne({email}).select('_id').lean()
    if (user) {
      await EventImage.deleteMany({uploadedBy:user._id})
      await UserPreference.deleteOne({user:user._id})
      await User.deleteOne({_id:user._id})
    }
    const organizer=await User.findOne({email:organizerEmail}).select('_id').lean()
    if (organizer) {
      await EventImage.deleteMany({uploadedBy:organizer._id})
      await UserPreference.deleteOne({user:organizer._id})
      await User.deleteOne({_id:organizer._id})
    }
    await mongoose.disconnect()
  }
})
