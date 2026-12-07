import type { ProviderStatus } from './index.js'
import type { NormalizedEvent } from '../sources/rss.js'

let devpostState:{status:'connected'|'failed'|'unverified';error?:string}={status:'unverified'}

type DevpostHackathon={
  id:number
  title:string
  displayed_location?:{icon?:string;location?:string}
  open_state?:string
  thumbnail_url?:string
  url:string
  submission_period_dates?:string
  themes?:Array<{name?:string}>
  prize_amount?:string
  organization_name?:string
  invite_only?:boolean
  eligibility_requirement_invite_only_description?:string|null
}

const monthNames=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

function parseMonthDay(value:string,year:number):Date|null {
  const match=value.trim().match(/^([A-Za-z]+)\s+(\d{1,2})(?:,\s*(\d{4}))?/)
  if (!match) return null
  const monthIndex=monthNames.findIndex(name=>name.toLowerCase()===match[1].slice(0,3).toLowerCase())
  if (monthIndex<0) return null
  const resolvedYear=match[3]?Number(match[3]):year
  return new Date(Date.UTC(resolvedYear,monthIndex,Number(match[2]),12))
}

function rangeDates(value:string|undefined):{startAt:Date;endAt:Date}|null {
  if (!value) return null
  const years=[...value.matchAll(/(20\d{2})/g)].map(match=>Number(match[1]))
  const year=years[0]||new Date().getUTCFullYear()
  const range=value.split(/\s+-\s+/)
  if (range.length===1) {
    const date=parseMonthDay(range[0],year)
    return date?{startAt:date,endAt:date}:null
  }
  const end=parseMonthDay(range[1],years[1]||year)
  const start=parseMonthDay(range[0],year)
  if (!start||!end) return null
  if (start.getTime()>end.getTime()) start.setUTCFullYear(end.getUTCFullYear())
  if (start.getTime()>end.getTime()) start.setUTCMonth(end.getUTCMonth(),end.getUTCDate())
  return {startAt:start,endAt:end}
}

function safeImage(value:string|undefined):string|undefined {
  if (!value) return undefined
  const url=value.startsWith('//')?`https:${value}`:value
  if (!/https:\/\/assets\.devpost\.com\/assets\/defaults\/thumbnail-placeholder/.test(url)) {
    if (/\.gif$/i.test(url)&&url.includes('assets.devpost.com')) return undefined
  }
  try {
    const parsed=new URL(url)
    if (parsed.protocol==='https:'&&!parsed.username&&!parsed.password) return parsed.toString()
  } catch {}
  return undefined
}

async function fetchDevpostPage(page:number):Promise<DevpostHackathon[]> {
  const response=await fetch(`https://devpost.com/api/hackathons.json?page=${page}`,{
    signal:AbortSignal.timeout(20_000),
    headers:{accept:'application/json','user-agent':'onlineworkshop.in-event-discovery/1.0'},
  })
  if (!response.ok) throw new Error(`Devpost public API returned HTTP ${response.status}`)
  const body=await response.json() as {hackathons?:DevpostHackathon[]}
  if (!Array.isArray(body.hackathons)) throw new Error('Devpost public API returned an unexpected response')
  return body.hackathons
}

export async function fetchDevpostEvents(pageCount=100):Promise<NormalizedEvent[]> {
  const pages=await Promise.all(Array.from({length:pageCount},(_,index)=>fetchDevpostPage(index+1)))
  const events:NormalizedEvent[]=[]
  for (const item of pages.flat()) {
    if (item.displayed_location?.location?.toLowerCase()!== 'online') continue
    if (item.open_state&&item.open_state!=='open') continue
    if (!item.url||!item.title) continue
    const dates=rangeDates(item.submission_period_dates)
    if (!dates||dates.endAt.getTime()<Date.now()) continue
    const availableStartAt=dates.startAt.getTime()<Date.now()?new Date(Date.now()+24*60*60*1000):dates.startAt
    const category=item.themes?.[0]?.name||'Artificial Intelligence'
    events.push({
      title:item.title,
      description:item.invite_only
        ?`Online hackathon by ${item.organization_name||'Devpost organizer'}. Eligibility is restricted: ${item.eligibility_requirement_invite_only_description||'invite or participant eligibility required'}.`
        :`Online hackathon by ${item.organization_name||'Devpost organizer'}${item.themes?.length?` covering ${item.themes.map(theme=>theme.name).filter(Boolean).join(', ')}`:''}.`,
      organizer:item.organization_name||'Devpost organizer',
      organizerCountry:'Global',
      continent:'Global',
      participantCountries:['Global'],
      participantScope:'global',
      category,
      startAt:availableStartAt,
      endAt:dates.endAt,
      deadline:dates.endAt,
      timeZone:'UTC',
      platform:'Online',
      online:true,
      registrationUrl:item.url,
      cover:safeImage(item.thumbnail_url),
      priceStatus:'unverified',
      sourceName:'Devpost',
      sourceUrl:item.url,
      sourceFeedUrl:'https://devpost.com/api/hackathons.json',
      beginnerFriendly:item.themes?.some(theme=>theme.name?.toLowerCase().includes('beginner'))||undefined,
    })
  }
  return events
}

export const devpostConnector={
  name:'devpost' as const,
  credentialKeys:['DEVPOST_API_KEY'],
  status():ProviderStatus {
    const credentialsConfigured=Boolean(process.env.DEVPOST_API_KEY)
    if (devpostState.status==='connected') {
      return {
        name:'devpost',
        status:'connected',
        credentialsConfigured,
        connected:true,
        reason:'The permitted public Devpost API returned valid online-event data.',
      }
    }
    return {
      name:'devpost',
      status:'not_configured',
      credentialsConfigured,
      connected:false,
      reason:devpostState.status==='failed'
        ?`The public Devpost API check failed: ${devpostState.error||'unknown error'}`
        :'The public Devpost API has not been successfully reached.',
    }
  },
  async sync(pageCount=6):Promise<NormalizedEvent[]> {
    try {
      const events=await fetchDevpostEvents(pageCount)
      devpostState={status:'connected'}
      return events
    } catch(error) {
      devpostState={status:'failed',error:error instanceof Error?error.message:String(error)}
      throw error
    }
  },
}
