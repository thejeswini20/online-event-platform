import assert from 'node:assert/strict'
import test from 'node:test'
import { parseFeedXml, type FeedConfig } from './rss.js'

const feed:FeedConfig={
  name:'Test source',
  url:'https://events.example.test/feed.xml',
  country:'Test country',
  continent:'Europe',
  timeZone:'Europe/Berlin',
  organizer:'Test organizer',
  onlineOnly:true,
}

function document(items:string) {
  return `<?xml version="1.0"?><rss version="2.0"><channel>${items}</channel></rss>`
}

function item(fields:string,title='Sample event') {
  return `<item><title>${title}</title><link>https://events.example.test/event</link><eventStart>2026-12-01T10:00:00Z</eventStart>${fields}</item>`
}

test('only explicit zero-cost source metadata qualifies as verified free',()=>{
  const parsed=parseFeedXml(document(item('<isFree>true</isFree><certificatePrice>25 USD</certificatePrice>')),feed)
  assert.equal(parsed[0]?.priceStatus,'verified_free')
  assert.match(parsed[0]?.priceEvidence??'',/explicitly marks this event free/)
})

test('ambiguous use of free in descriptive text remains unverified',()=>{
  const parsed=parseFeedXml(document(item('<description>Join our free event; pricing details coming soon.</description>')),feed)
  assert.equal(parsed[0]?.priceStatus,'unverified')
})

test('paid entries are preserved for review but never mislabeled free',()=>{
  const parsed=parseFeedXml(document(item('<price>25 USD</price>')),feed)
  assert.equal(parsed[0]?.priceStatus,'paid')
})

test('conflicting zero and positive pricing metadata is never verified free',()=>{
  const parsed=parseFeedXml(document(item('<isFree>true</isFree><price>25 USD</price>')),feed)
  assert.equal(parsed[0]?.priceStatus,'paid')
  assert.match(parsed[0]?.priceEvidence??'',/conflicting/)
})

test('requires a valid time zone and event times with an explicit offset',()=>{
  const noOffset=item('<isFree>true</isFree>').replace('2026-12-01T10:00:00Z','2026-12-01T10:00:00')
  const invalidZone=parseFeedXml(document(item('<isFree>true</isFree><eventTimeZone>Invalid/Zone</eventTimeZone>')),feed)
  assert.equal(parseFeedXml(document(noOffset),feed).length,0)
  assert.equal(invalidZone.length,0)
})

test('does not ingest in-person entries unless the configured feed is online-only',()=>{
  const mixedFeed={...feed,onlineOnly:false}
  const parsed=parseFeedXml(document(item('<isFree>true</isFree><online>false</online>')),mixedFeed)
  assert.equal(parsed.length,0)
})

test('extracts official image URLs from RSS media thumbnails and enclosures',()=>{
  const parsed=parseFeedXml(document(item(
    '<media:thumbnail xmlns:media="http://search.yahoo.com/mrss/" url="https://images.example.test/webinar.jpg"/>'
    +'<enclosure url="https://images.example.test/flyer.png" type="image/png"/>',
  )),feed)
  assert.equal(parsed[0]?.cover,'https://images.example.test/webinar.jpg')
})

test('does not mistake a video enclosure for event artwork',()=>{
  const parsed=parseFeedXml(document(item('<enclosure url="https://media.example.test/webinar.mp4"/>')),feed)
  assert.equal(parsed[0]?.cover,undefined)
})

test('extracts an image from HTML descriptions but ignores unsafe image URLs',()=>{
  const unsafe=parseFeedXml(document(item('<image>http://images.example.test/insecure.png</image>')),feed)
  const html=parseFeedXml(document(item('<description><![CDATA[<img src="https://images.example.test/event.png" alt="Event">]]></description>')),feed)
  assert.equal(unsafe[0]?.cover,undefined)
  assert.equal(html[0]?.cover,'https://images.example.test/event.png')
})
