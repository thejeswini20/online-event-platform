import type { ProviderStatus } from './index.js'
import type { NormalizedEvent } from '../sources/rss.js'

let eventbriteState:{status:'connected'|'failed'|'unverified';error?:string}={status:'unverified'}

type EventbriteItem={
  item?:{
    name?:string
    description?:string
    startDate?:string
    endDate?:string
    image?:string
    url?:string
    location?:{url?:string}
    eventAttendanceMode?:string
  }
}

async function fetchEventbritePage(page:number):Promise<NormalizedEvent[]> {
  const response=await fetch(`https://www.eventbrite.com/d/online/all-events/?page=${page}`,{
    signal:AbortSignal.timeout(30_000),
    headers:{accept:'text/html','user-agent':'Mozilla/5.0 (compatible; onlineworkshop.in/1.0)'},
  })
  if (!response.ok) throw new Error(`Eventbrite public page returned HTTP ${response.status}`)
  const html=await response.text()
  const scripts=[...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
  const events:NormalizedEvent[]=[]
  for (const script of scripts) {
    let data:unknown
    try { data=JSON.parse(script[1].trim()) } catch { continue }
    const list=(Array.isArray(data)?data[0]:data) as {itemListElement?:EventbriteItem[]}|undefined
    for (const entry of list?.itemListElement||[]) {
      const item=entry.item
      if (!item?.name||!item.url||item.eventAttendanceMode!=='https://schema.org/OnlineEventAttendanceMode') continue
      const startAt=new Date(`${item.startDate}T12:00:00Z`)
      const endAt=item.endDate?new Date(`${item.endDate}T12:00:00Z`):undefined
      if (Number.isNaN(startAt.getTime())||(endAt?.getTime()??startAt.getTime())<Date.now()) continue
      events.push({
        title:item.name,
        description:item.description,
        organizer:'Eventbrite organizer',
        organizerCountry:'Global',
        continent:'Global',
        participantCountries:['Global'],
        participantScope:'global',
        category:'General',
        startAt,
        endAt,
        deadline:endAt,
        timeZone:'UTC',
        platform:'Online',
        online:true,
        registrationUrl:item.url,
        cover:item.image?.startsWith('https://')?item.image:undefined,
        priceStatus:'unverified',
        sourceName:'Eventbrite',
        sourceUrl:item.url,
        sourceFeedUrl:`https://www.eventbrite.com/d/online/all-events/?page=${page}`,
      })
    }
  }
  return events
}

export async function fetchEventbriteEvents(pageCount=5):Promise<NormalizedEvent[]> {
  const batches=await Promise.all(Array.from({length:pageCount},(_,index)=>fetchEventbritePage(index+1)))
  const byUrl=new Map<string,NormalizedEvent>()
  for (const event of batches.flat()) byUrl.set(event.sourceUrl,event)
  return [...byUrl.values()]
}

export const eventbriteConnector={
  name:'eventbrite' as const,
  credentialKeys:['EVENTBRITE_TOKEN'],
  status():ProviderStatus {
    const credentialsConfigured=Boolean(process.env.EVENTBRITE_TOKEN)
    if (eventbriteState.status==='connected') {
      return {name:'eventbrite',status:'connected',credentialsConfigured,connected:true,reason:'The permitted public Eventbrite page returned valid OnlineEvent JSON-LD listings.'}
    }
    return {
      name:'eventbrite',
      status:'not_configured',
      credentialsConfigured,
      connected:false,
      reason:eventbriteState.status==='failed'
        ?`The public Eventbrite page check failed: ${eventbriteState.error||'unknown error'}`
        :'The public Eventbrite page has not been successfully reached.',
    }
  },
  async sync(pageCount=5):Promise<NormalizedEvent[]> {
    try {
      const events=await fetchEventbriteEvents(pageCount)
      eventbriteState={status:'connected'}
      return events
    } catch(error) {
      eventbriteState={status:'failed',error:error instanceof Error?error.message:String(error)}
      throw error
    }
  },
}
