export type ProviderName='eventbrite'|'meetup'|'sessionize'|'devpost'

export type ProviderStatus={
  name:ProviderName
  status:'not_configured'|'adapter_not_implemented'|'connected'
  credentialsConfigured:boolean
  connected:boolean
  reason:string
}

import { eventbriteConnector } from './eventbrite.js'
import { meetupConnector } from './meetup.js'
import { sessionizeConnector } from './sessionize.js'
import { devpostConnector } from './devpost.js'

export const providerConnectors=[eventbriteConnector,meetupConnector,sessionizeConnector,devpostConnector]

export function providerStatuses():ProviderStatus[] {
  return [
    eventbriteConnector.status(),
    meetupConnector.status(),
    sessionizeConnector.status(),
    devpostConnector.status(),
  ]
}
