import { XMLParser } from 'fast-xml-parser'

export type FeedConfig = {
  id?:string
  name:string
  url:string
  country:string
  region?:string
  continent:string
  timeZone:string
  organizer?:string
  category?:string
  onlineOnly?:boolean
}

export type NormalizedEvent = {
  title:string
  description?:string
  organizer:string
  organizerCountry:string
  organizerRegion?:string
  continent:string
  participantCountries:string[]
  participantScope:'global'|'international'|'country'|'unspecified'
  category:string
  startAt:Date
  endAt?:Date
  deadline?:Date
  timeZone:string
  platform?:string
  online:boolean
  registrationUrl:string
  cover?:string
  priceStatus:'verified_free'|'unverified'|'paid'
  priceEvidence?:string
  sourceName:string
  sourceId?:string
  sourceUrl:string
  sourceFeedUrl:string
  beginnerFriendly?:boolean
  certificateAvailable?:boolean
  studentEligible?:boolean
  professionalEligible?:boolean
}

const parser = new XMLParser({
  ignoreAttributes:false,
  attributeNamePrefix:'@_',
  removeNSPrefix:true,
  parseTagValue:false,
  trimValues:true,
})

function entries(value:unknown):Record<string,unknown>[] {
  if (!value) return []
  return (Array.isArray(value)?value:[value]).filter((item):item is Record<string,unknown> => typeof item==='object' && item!==null)
}

function text(value:unknown):string|undefined {
  if (typeof value==='string' || typeof value==='number' || typeof value==='boolean') return String(value).trim()
  if (value && typeof value==='object') {
    const record=value as Record<string,unknown>
    return text(record['#text'] ?? record['@_value'] ?? record['@_href'])
  }
  return undefined
}

function field(item:Record<string,unknown>, names:string[]):string|undefined {
  for (const [key,value] of Object.entries(item)) {
    if (names.includes(key.toLowerCase().replace(/[-_]/g,''))) {
      const result=text(value)
      if (result) return result
    }
  }
  return undefined
}

function imageUrl(value:unknown,requireImageEvidence=false):string|undefined {
  if (typeof value==='string') {
    const safeUrl=safeHttpsUrl(value)
    if (!safeUrl || requireImageEvidence&&!/\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(new URL(safeUrl).pathname)) return undefined
    return safeUrl
  }
  if (!value || typeof value!=='object') return undefined
  const record=value as Record<string,unknown>
  const type=text(record['@_type']??record.type)
  if (type && !type.toLowerCase().startsWith('image/')) return undefined
  for (const key of ['@_url','@_href','@_src','url','href','src','#text']) {
    const url=text(record[key])
    const safeUrl=safeHttpsUrl(url)
    if (!safeUrl) continue
    if (requireImageEvidence && !type && !/\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(new URL(safeUrl).pathname)) continue
    return safeUrl
  }
  return undefined
}

function coverFor(item:Record<string,unknown>):string|undefined {
  const explicitNames=['image','cover','banner','thumbnail','imageurl','poster','picture']
  for (const [key,value] of Object.entries(item)) {
    const normalized=key.toLowerCase().replace(/[-_]/g,'')
    if (explicitNames.includes(normalized)) {
      const cover=imageUrl(value)
      if (cover) return cover
    }
  }

  for (const [key,value] of Object.entries(item)) {
    const normalized=key.toLowerCase().replace(/[-_]/g,'')
    if (!['mediathumbnail','mediacontent','thumbnail','content','enclosure','mediagroup'].includes(normalized)) continue
    const cover=imageUrl(value,['mediacontent','content','enclosure'].includes(normalized))
    if (cover) return cover
    for (const nested of entries(value)) {
      const nestedCover=coverFor(nested)
      if (nestedCover) return nestedCover
    }
  }

  const description=text(item.description)
  const image=description?.match(/<img\b[^>]*(?:src|data-src)\s*=\s*["']([^"']+)["']/i)?.[1]
  return imageUrl(image?.replace(/&amp;/gi,'&'))
}

function linkFor(item:Record<string,unknown>):string|undefined {
  const raw=item.link
  if (typeof raw==='string') return raw
  for (const link of entries(raw)) {
    if (!link['@_rel'] || link['@_rel']==='alternate') return text(link['@_href'])
  }
  return undefined
}

function safeHttpsUrl(value:string|undefined):string|undefined {
  if (!value) return undefined
  try {
    const url=new URL(value)
    if (url.protocol!=='https:' || url.username || url.password) return undefined
    if (['localhost','127.0.0.1','::1'].includes(url.hostname.toLowerCase())) return undefined
    return url.toString()
  } catch { return undefined }
}

function validDate(value:string|undefined):Date|undefined {
  if (!value || !/(Z|[+-]\d{2}:\d{2})$/i.test(value)) return undefined
  const date=new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

function truthy(value:string|undefined):boolean|undefined {
  if (!value) return undefined
  if (/^(true|yes|1)$/i.test(value)) return true
  if (/^(false|no|0)$/i.test(value)) return false
  return undefined
}

function classifyPrice(item:Record<string,unknown>):{status:NormalizedEvent['priceStatus'];evidence?:string} {
  const explicitFree=field(item,['isfree','free'])
  const price=field(item,['price','cost','ticketprice','admissionprice'])
  const flag=truthy(explicitFree)
  const zeroPrice=Boolean(price && /^(free|0(?:\.0+)?(?:\s*[a-z]{3})?|0\s*(?:usd|eur|gbp|cad|aud|inr|jpy))$/i.test(price))
  const amount=price?.match(/^\s*([0-9]+(?:\.[0-9]+)?)/)
  const positivePrice=Boolean((amount && Number(amount[1])>0) || (price && /(?:paid|subscription|purchase|ticket required)/i.test(price)))
  if (flag===true && positivePrice) return {status:'paid',evidence:`Source feed has conflicting free and paid pricing metadata (${explicitFree}; ${price}).`}
  if (flag===false && zeroPrice) return {status:'unverified',evidence:`Source feed has conflicting free-status and zero-price metadata (${explicitFree}; ${price}).`}
  if (flag===true && (!price || zeroPrice)) return {status:'verified_free',evidence:`Source feed explicitly marks this event free${price?` (${price})`:` (${explicitFree})`}.`}
  if (zeroPrice) return {status:'verified_free',evidence:`Source feed declares a zero-cost price (${price}).`}
  if (positivePrice) {
    return {status:'paid',evidence:`Source feed indicates payment is required (${price}).`}
  }
  return {status:'unverified'}
}

export function configuredFeeds():FeedConfig[] {
  const raw=process.env.EVENT_RSS_FEEDS
  if (!raw) return []
  let parsed:unknown
  try { parsed=JSON.parse(raw) } catch (error) { throw new Error(`EVENT_RSS_FEEDS must be valid JSON: ${String(error)}`) }
  if (!Array.isArray(parsed)) throw new Error('EVENT_RSS_FEEDS must be a JSON array')
  return parsed.map((item,index)=>{
    if (!item || typeof item!=='object') throw new Error(`RSS feed #${index+1} must be an object`)
    const config=item as Record<string,unknown>
    const url=safeHttpsUrl(text(config.url))
    const timeZone=text(config.timeZone)
    if (!text(config.name) || !url || !text(config.country) || !text(config.continent) || !timeZone) {
      throw new Error(`RSS feed #${index+1} requires name, HTTPS url, country, continent, and timeZone`)
    }
    try { new Intl.DateTimeFormat('en',{timeZone}) } catch { throw new Error(`RSS feed #${index+1} has an invalid timeZone`) }
    return {
      name:text(config.name)!,url,country:text(config.country)!,region:text(config.region),continent:text(config.continent)!,
      timeZone,organizer:text(config.organizer),onlineOnly:config.onlineOnly===true,
      category:text(config.category),
    }
  })
}

export function parseFeedXml(xml:string,feed:FeedConfig):NormalizedEvent[] {
  if (xml.length>5_000_000) throw new Error('Feed exceeds the 5 MB size limit')
  const document=parser.parse(xml) as Record<string,unknown>
  const rss=document.rss as Record<string,unknown>|undefined
  const channel=(rss?.channel ?? document.feed) as Record<string,unknown>|undefined
  if (!channel) throw new Error('Unsupported RSS or Atom document')
  const items=entries(channel.item ?? channel.entry)
  const result:NormalizedEvent[]=[]
  for (const item of items) {
    const title=field(item,['title'])
    const sourceUrl=safeHttpsUrl(linkFor(item) ?? field(item,['url']))
    const startAt=validDate(field(item,['startdate','eventstart','startdatetime','datetime']))
    if (!title || !sourceUrl || !startAt) continue

    const free=classifyPrice(item)
    const onlineValue=truthy(field(item,['online','virtual','onlineevent']))
    const online=onlineValue ?? feed.onlineOnly===true
    if (!online) continue
    const participantScope=field(item,['participantscope','eligibilityscope'])
    const scope=participantScope?.toLowerCase()
    const timeZone=field(item,['timezone','eventtimezone']) ?? feed.timeZone
    try { new Intl.DateTimeFormat('en',{timeZone}) } catch { continue }
    result.push({
      title,
      description:field(item,['description','summary']),
      organizer:field(item,['organizer','host']) ?? feed.organizer ?? feed.name,
      organizerCountry:feed.country,
      organizerRegion:field(item,['region','organizerregion']) ?? feed.region,
      continent:feed.continent,
      participantCountries:(field(item,['participantcountries','eligiblecountries']) ?? '').split(',').map(country=>country.trim()).filter(Boolean),
      participantScope:scope==='global'?'global':scope==='country'?'country':scope==='international'?'international':'unspecified',
      category:field(item,['category','topic']) ?? feed.category ?? 'General',
      startAt,
      endAt:validDate(field(item,['enddate','eventend','enddatetime'])),
      deadline:validDate(field(item,['registrationdeadline','deadline'])),
      timeZone,
      platform:field(item,['platform','meetingplatform']),
      online,
      registrationUrl:safeHttpsUrl(field(item,['registrationurl','registerurl','registration'])) ?? sourceUrl,
      cover:coverFor(item),
      priceStatus:free.status,
      priceEvidence:free.evidence,
      sourceName:feed.name,
      sourceId:feed.id,
      sourceUrl,
      sourceFeedUrl:feed.url,
      beginnerFriendly:truthy(field(item,['beginnerfriendly'])),
      certificateAvailable:truthy(field(item,['certificate','certificateavailable'])),
      studentEligible:truthy(field(item,['studenteligible','studentseligible'])),
      professionalEligible:truthy(field(item,['professionaleligible','professionalseligible'])),
    })
  }
  return result
}

export async function fetchFeedEvents(feed:FeedConfig):Promise<NormalizedEvent[]> {
  const response=await fetch(feed.url,{signal:AbortSignal.timeout(20_000),headers:{accept:'application/rss+xml, application/atom+xml, application/xml, text/xml'}})
  if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`)
  return parseFeedXml(await response.text(),feed)
}
