import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowDownToLine, ArrowLeft, Bookmark, CalendarDays, Check, Clock3,
  ExternalLink, Globe2, Share2, ShieldCheck, Video,
} from 'lucide-react'
import { apiRequest, useAuth } from './auth'
import { apiFetch } from './api'
import { readApiResponse } from './api-response'
import { EventCover } from './EventCover'
import { SiteFooter, SiteHeader } from './Layout'

type EventRecord = {
  _id: string; title: string; description?: string; organizer: string; organizerCountry: string; organizerRegion?: string
  continent: string; participantCountries: string[]; participantScope: string; category: string; startAt: string; endAt?: string
  deadline?: string; timeZone: string; platform?: string; registrationUrl: string; sourceName: string; sourceUrl: string
  priceEvidence?: string; priceEvidenceSource?: string; priceVerifiedAt?: string; cover?: string
  priceStatus: 'verified_free' | 'unverified' | 'paid'; difficulty?: string; durationMinutes?: number
  whatYouLearn?: string[]; prerequisites?: string[]; recordingAvailable?: boolean; sponsored?: boolean
  speakers?: { name: string; role?: string; bio?: string }[]; agenda?: { time?: string; title: string; description?: string }[]
  certificateAvailable?: boolean; beginnerFriendly?: boolean; studentEligible?: boolean; professionalEligible?: boolean
}

export function EventDetailsScreen() {
  const { id } = useParams()
  const { user } = useAuth()
  const [event, setEvent] = useState<EventRecord | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [timeZone, setTimeZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [timeZoneWarning, setTimeZoneWarning] = useState('')
  const [saved, setSaved] = useState(false)
  const [registered, setRegistered] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const localSaved = JSON.parse(localStorage.getItem('eventsphere:saved') || '[]') as string[]
    const localReg = JSON.parse(localStorage.getItem('eventsphere:registered') || '[]') as string[]
    if (id) {
      setSaved(localSaved.includes(id))
      setRegistered(localReg.includes(id))
    }
  }, [id])

  useEffect(() => {
    const controller = new AbortController()
    apiFetch(`/api/events/${id}`, { signal: controller.signal }).then(async (response) => {
      const body = await readApiResponse<{ event: EventRecord; error?: string }>(response)
      if (!response.ok) throw new Error(body.error || 'Unable to load event.')
      return body.event as EventRecord
    }).then(setEvent).catch((requestError) => {
      if (requestError instanceof DOMException && requestError.name === 'AbortError') return
      setError(requestError instanceof Error ? requestError.message : 'Unable to load event.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [id])

  useEffect(() => {
    if (!user) return
    apiRequest('/api/users/me').then((body) => {
      setTimeZone(body.preferences?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone)
      if (id) setSaved((body.user.savedEvents ?? []).map(String).includes(id))
    }).catch((err) => setTimeZoneWarning(err instanceof Error ? err.message : 'Could not load time-zone preference.'))
  }, [user, id])

  async function toggleSaved() {
    if (!event) return
    const removing = saved
    if (user) {
      try {
        await apiRequest(`/api/users/me/saved/${event._id}`, { method: removing ? 'DELETE' : 'POST', body: removing ? undefined : '{}' })
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Could not update saved workshops.')
        return
      }
    } else {
      const current = new Set(JSON.parse(localStorage.getItem('eventsphere:saved') || '[]') as string[])
      removing ? current.delete(event._id) : current.add(event._id)
      localStorage.setItem('eventsphere:saved', JSON.stringify([...current]))
    }
    setSaved(!removing)
    setNotice(removing ? 'Removed from saved workshops.' : 'Saved to your workshops.')
  }

  async function markRegistered() {
    if (!event) return
    if (user) {
      try {
        await apiRequest(`/api/events/${event._id}/register`, { method: 'POST', body: JSON.stringify({ externallyConfirmed: true }) })
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Could not record registration.')
        return
      }
    } else {
      const current = new Set(JSON.parse(localStorage.getItem('eventsphere:registered') || '[]') as string[])
      current.add(event._id)
      localStorage.setItem('eventsphere:registered', JSON.stringify([...current]))
    }
    setRegistered(true)
    setNotice('Marked as registered based on your confirmation.')
  }

  async function shareEvent() {
    if (!event) return
    const url = window.location.href
    try {
      if (navigator.share) await navigator.share({ title: event.title, url })
      else {
        await navigator.clipboard.writeText(url)
        setNotice('Workshop link copied.')
      }
    } catch { /* user cancelled */ }
  }

  function downloadCalendar() {
    if (!event) return
    const formatDate = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
    const escapeText = (text: string) => text.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n')
    const start = new Date(event.startAt)
    const end = event.endAt ? new Date(event.endAt) : new Date(start.getTime() + 60 * 60 * 1000)
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//onlineworkshop.in//Online Workshops//EN', 'BEGIN:VEVENT',
      `UID:${event._id}@eventsphere`, `DTSTAMP:${formatDate(new Date())}`, `DTSTART:${formatDate(start)}`,
      `DTEND:${formatDate(end)}`, `SUMMARY:${escapeText(event.title)}`,
      `DESCRIPTION:${escapeText(`${event.organizer} · ${event.sourceUrl}`)}`, `URL:${event.registrationUrl}`,
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n')
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `onlineworkshop-${event._id}.ics`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  if (loading) return <main className="account-page"><SiteHeader /><div className="route-loading">Loading workshop details…</div></main>
  if (error || !event) {
    return (
      <main className="account-page">
        <SiteHeader />
        <div className="account-card">
          <h1>Workshop unavailable</h1>
          <p className="muted-copy">{error || 'This workshop is no longer available.'}</p>
          <Link className="inline-back" to="/explore"><ArrowLeft size={14} /> Back to workshops</Link>
        </div>
        <SiteFooter />
      </main>
    )
  }

  const organizerTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short', timeZone: event.timeZone }).format(new Date(event.startAt))
  const localTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short', timeZone }).format(new Date(event.startAt))

  return (
    <main className="account-page">
      <SiteHeader />
      <div className="detail-shell">
        <Link className="inline-back detail-breadcrumb" to="/explore"><ArrowLeft size={14} /> Back to all workshops</Link>

        <div className="detail-layout">
          <article className="event-detail">
            <div className="detail-cover"><EventCover src={event.cover} title={event.title} category={event.category} /></div>
            <div className="detail-body">
              <div className="detail-pills">
                <span className={`free-badge price-${event.priceStatus}`}>
                  {event.priceStatus === 'verified_free' ? 'Verified free' : event.priceStatus === 'paid' ? 'Paid' : 'Price unverified'}
                </span>
                <span className="category-pill">{event.category}</span>
                {event.sponsored && <span className="sponsored-label">Sponsored</span>}
                {event.difficulty && <span className="meta-tag">{event.difficulty}</span>}
              </div>

              <h1>{event.title}</h1>
              <p className="detail-organizer">
                Hosted by <strong>{event.organizer}</strong> · {event.organizerCountry}{event.organizerRegion ? `, ${event.organizerRegion}` : ''} · {event.continent}
              </p>

              {(event.certificateAvailable || event.beginnerFriendly || event.recordingAvailable || event.studentEligible || event.professionalEligible) && (
                <div className="detail-highlights-bar">
                  {event.beginnerFriendly && <span><ShieldCheck size={14} /> Beginner friendly</span>}
                  {event.certificateAvailable && <span><ShieldCheck size={14} /> Certificate available</span>}
                  {event.recordingAvailable && <span><Video size={14} /> Recording available</span>}
                  {event.studentEligible && <span><Globe2 size={14} /> Students eligible</span>}
                  {event.professionalEligible && <span><Globe2 size={14} /> Professionals eligible</span>}
                </div>
              )}

              {event.description && <section><h2>About this workshop</h2><p>{event.description}</p></section>}
              {!!event.whatYouLearn?.length && <section><h2>What you’ll learn</h2><ul className="detail-list">{event.whatYouLearn.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul></section>}
              {!!event.prerequisites?.length && <section><h2>Prerequisites</h2><ul className="detail-list">{event.prerequisites.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul></section>}
              {!!event.speakers?.length && (
                <section>
                  <h2>Speakers</h2>
                  <div className="detail-speakers">
                    {event.speakers.map((speaker, index) => (
                      <article key={`${speaker.name}-${index}`}>
                        <strong>{speaker.name}</strong>
                        {speaker.role && <span>{speaker.role}</span>}
                        {speaker.bio && <p>{speaker.bio}</p>}
                      </article>
                    ))}
                  </div>
                </section>
              )}
              {!!event.agenda?.length && (
                <section>
                  <h2>Agenda</h2>
                  <div className="detail-agenda">
                    {event.agenda.map((item, index) => (
                      <article key={`${item.time}-${item.title}-${index}`}>
                        <time>{item.time || 'Session'}</time>
                        <div><strong>{item.title}</strong>{item.description && <p>{item.description}</p>}</div>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </article>

          <aside className="detail-sidebar">
            <div className="detail-sidebar-card">
              <div className="detail-facts-vertical">
                <div>
                  <CalendarDays size={17} />
                  <span><strong>Your time ({timeZone})</strong>{localTime}</span>
                </div>
                <div>
                  <Clock3 size={17} />
                  <span><strong>Organizer time ({event.timeZone})</strong>{organizerTime}</span>
                </div>
                <div>
                  <Globe2 size={17} />
                  <span><strong>Participation</strong>{event.participantCountries.length ? event.participantCountries.join(', ') : event.participantScope === 'global' ? 'Open worldwide' : 'Confirm eligibility with organizer'}</span>
                </div>
                {event.platform && (
                  <div>
                    <Video size={17} />
                    <span><strong>Platform</strong>{event.platform}</span>
                  </div>
                )}
                {event.durationMinutes && (
                  <div>
                    <Clock3 size={17} />
                    <span><strong>Duration</strong>{event.durationMinutes} minutes</span>
                  </div>
                )}
                {event.deadline && (
                  <div>
                    <Clock3 size={17} />
                    <span><strong>Registration deadline</strong>{new Date(event.deadline).toLocaleString()}</span>
                  </div>
                )}
              </div>
              {timeZoneWarning && <p className="muted-copy">Using browser time zone. {timeZoneWarning}</p>}

              <div className={`verification-panel price-panel-${event.priceStatus}`}>
                <ShieldCheck size={18} />
                <div>
                  <strong>{event.priceStatus === 'verified_free' ? 'Verified free admission' : event.priceStatus === 'paid' ? 'Paid workshop' : 'Pricing not verified'}</strong>
                  <p>{event.priceStatus === 'verified_free' ? event.priceEvidence || 'Official source confirms zero-cost admission.' : event.priceStatus === 'paid' ? 'Paid admission is stated by the approved listing.' : 'Check the organiser’s official page for current pricing.'}</p>
                  <small>{event.priceStatus === 'verified_free' ? `Evidence: ${event.priceEvidenceSource || event.sourceName}${event.priceVerifiedAt ? ` · ${new Date(event.priceVerifiedAt).toLocaleDateString()}` : ''}` : 'Always review the organiser’s latest registration information.'}</small>
                </div>
              </div>

              <div className="detail-sidebar-actions">
                <a className="register-btn detail-primary-cta" href={event.registrationUrl} target="_blank" rel="noreferrer">
                  <span>Register on official page</span>
                  <ExternalLink size={15} />
                </a>
                <div className="detail-secondary-grid">
                  <button type="button" className="details-btn" onClick={() => void toggleSaved()}>
                    <Bookmark size={14} fill={saved ? 'currentColor' : 'none'} />
                    <span>{saved ? 'Saved' : 'Save'}</span>
                  </button>
                  <button type="button" className="details-btn" onClick={downloadCalendar}>
                    <ArrowDownToLine size={14} />
                    <span>Calendar</span>
                  </button>
                  <button type="button" className="details-btn" onClick={() => void shareEvent()}>
                    <Share2 size={14} />
                    <span>Share</span>
                  </button>
                  <button type="button" className={`details-btn ${registered ? 'is-registered' : ''}`} disabled={registered} onClick={() => void markRegistered()}>
                    <Check size={14} />
                    <span>{registered ? 'Registered' : 'I registered'}</span>
                  </button>
                </div>
                <a className="source-external-link" href={event.sourceUrl} target="_blank" rel="noreferrer">
                  View original listing ({event.sourceName}) <ExternalLink size={12} />
                </a>
              </div>
              {notice && <p className="form-message form-success" role="status">{notice}</p>}
            </div>
          </aside>
        </div>
      </div>
      <SiteFooter />
    </main>
  )
}
