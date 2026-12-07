import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine, ArrowRight, Bookmark, BrainCircuit, BriefcaseBusiness, CalendarDays,
  Check, ChevronDown, Clock3, Code2, ExternalLink, Globe2, GraduationCap, LayoutGrid,
  List, Palette, Search, Share2, ShieldCheck, SlidersHorizontal, X,
} from 'lucide-react'
import { Link, Navigate, Route, Routes, useSearchParams } from 'react-router-dom'
import { apiRequest, AuthProvider, ProtectedRoute, useAuth } from './auth'
import { apiFetch } from './api'
import { readApiResponse } from './api-response'
import { AuthScreen, ProfileScreen } from './AuthScreens'
import { AdminScreen } from './AdminScreen'
import { AdminEventManagementScreen } from './AdminEventManagementScreen'
import { EventDetailsScreen } from './EventDetailsScreen'
import { EventSubmissionScreen } from './EventSubmissionScreen'
import { EventCover } from './EventCover'
import { AboutScreen, CategoriesScreen, NewsletterSection, WorkshopHighlights } from './DiscoveryPages'
import { OrganizerDashboardScreen } from './OrganizerDashboardScreen'
import { AdminCategoriesScreen, AdminUsersScreen } from './AdminAccessScreen'
import { SiteFooter, SiteHeader } from './Layout'
import { ThemeProvider } from './theme'

type Event = {
  _id: string
  title: string
  description?: string
  organizer: string
  organizerCountry: string
  continent: string
  participantCountries: string[]
  participantScope: 'global' | 'international' | 'country' | 'unspecified'
  category: string
  startAt: string
  endAt?: string
  timeZone: string
  deadline?: string
  duration?: string
  platform?: string
  registrationUrl: string
  cover?: string
  sourceName: string
  sourceUrl: string
  priceStatus: 'verified_free' | 'unverified' | 'paid'
  difficulty?: string
  durationMinutes?: number
  sponsored?: boolean
  priceEvidence?: string
  speakers?: { name: string; role?: string; bio?: string }[]
  agenda?: { time?: string; title: string; description?: string }[]
  viewCount?: number
  beginnerFriendly?: boolean
  certificateAvailable?: boolean
  studentEligible?: boolean
  professionalEligible?: boolean
}

type Coverage = {
  database: string
  sources: { name: string; country: string; continent: string; status: string; error?: string }[]
  countries: string[]
  continents: string[]
  regions: string[]
  categories: string[]
}

const launchCategories = [
  'Artificial Intelligence', 'Digital Marketing', 'Sales', 'UI/UX Design', 'Data Science', 'Startups',
  'Career Development', 'Agritech',
]
const continents = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania', 'Antarctica']
const categoryIcon = [BrainCircuit, Code2, ShieldCheck, Palette, BriefcaseBusiness, GraduationCap]
const dateOptions = ['Any date', 'Today', 'Tomorrow', 'This week', 'Next week', 'This month', 'Next month', 'Custom range']
const popularTopics = ['Artificial Intelligence', 'Data Science', 'UI/UX Design', 'Startups']

function localDateRange(option: string) {
  if (option === 'Any date' || option === 'Custom range') return {}
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  if (option === 'Tomorrow') start.setDate(start.getDate() + 1)
  if (option === 'Next week') start.setDate(start.getDate() + 7)
  if (option === 'Next month') start.setMonth(start.getMonth() + 1, 1)
  const end = new Date(start)
  if (option === 'Today' || option === 'Tomorrow') end.setDate(end.getDate() + 1)
  else if (option === 'This week' || option === 'Next week') end.setDate(end.getDate() + 7)
  else if (option === 'This month' || option === 'Next month') end.setMonth(end.getMonth() + 1, 1)
  return { from: start.toISOString(), to: end.toISOString() }
}

function localEventTime(date: string, timeZone: string, localTimeZone: string) {
  try {
    const instant = new Date(date)
    const original = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(instant)
    const local = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: localTimeZone }).format(instant)
    return { original, local }
  } catch {
    const value = new Date(date).toLocaleString()
    return { original: value, local: value }
  }
}

function DiscoveryScreen() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const [query, setQuery] = useState(() => searchParams.get('search') || '')
  const [events, setEvents] = useState<Event[]>([])
  const [coverage, setCoverage] = useState<Coverage>({ database: 'unknown', sources: [], countries: [], continents: [], regions: [], categories: [] })
  const [availableCategories, setAvailableCategories] = useState<Array<{ name: string; workshopCount?: number }>>(
    launchCategories.map((name) => ({ name })),
  )
  const [spotlightEvent, setSpotlightEvent] = useState<Event | null>(null)
  const [totalCatalogEvents, setTotalCatalogEvents] = useState<number>(0)
  const [sourcesExpanded, setSourcesExpanded] = useState(false)
  const [saved, setSaved] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem('eventsphere:saved') || '[]') as string[]))
  const [registered, setRegistered] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem('eventsphere:registered') || '[]') as string[]))
  const [preferredTimeZone, setPreferredTimeZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [savedOnly, setSavedOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [eventLayout, setEventLayout] = useState<'grid' | 'list'>(() => localStorage.getItem('eventsphere:event-layout') === 'list' ? 'list' : 'grid')
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false)
  const [country, setCountry] = useState('')
  const [continent, setContinent] = useState('')
  const [region, setRegion] = useState('')
  const [category, setCategory] = useState(() => searchParams.get('category') || '')
  const [pricing, setPricing] = useState('')
  const [sort, setSort] = useState<'upcoming' | 'newest'>('upcoming')
  const [datePreset, setDatePreset] = useState('Any date')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [closingSoon, setClosingSoon] = useState(false)
  const [beginner, setBeginner] = useState(false)
  const [certificate, setCertificate] = useState(false)
  const [eligibility, setEligibility] = useState('')
  const [difficulty, setDifficulty] = useState('')

  useEffect(() => {
    localStorage.setItem('eventsphere:event-layout', eventLayout)
  }, [eventLayout])

  useEffect(() => {
    apiFetch('/api/coverage').then(async (response) => {
      const body = await readApiResponse<Coverage>(response)
      if (!response.ok) throw new Error('Could not load configured source coverage.')
      return body
    }).then(setCoverage).catch(() => setCoverage({ database: 'unavailable', sources: [], countries: [], continents: [], regions: [], categories: [] }))
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/api/categories', { signal: controller.signal }).then(async (response) => {
      const body = await readApiResponse<{ categories: Array<{ name: string; workshopCount?: number }> }>(response)
      if (!response.ok) throw new Error('Could not load workshop categories.')
      return body.categories
    }).then((items) => setAvailableCategories(items.length ? items : launchCategories.map((name) => ({ name }))))
      .catch(() => setAvailableCategories(launchCategories.map((name) => ({ name }))))
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/api/events?limit=1', { signal: controller.signal }).then(async (response) => {
      const body = await readApiResponse<{ events: Event[]; total?: number }>(response)
      if (!response.ok) return
      if (typeof body.total === 'number') setTotalCatalogEvents(body.total)
      if (body.events?.[0]) setSpotlightEvent(body.events[0])
    }).catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!user) return
    apiRequest('/api/users/me').then((body) => {
      setSaved(new Set((body.user.savedEvents ?? []).map((id: unknown) => String(id))))
      setPreferredTimeZone(body.preferences?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone)
    }).catch((err) => setNotice(err instanceof Error ? err.message : 'Could not load saved events.'))
  }, [user])

  const filterKey = JSON.stringify([query, country, continent, region, category, pricing, difficulty, datePreset, from, to, closingSoon, beginner, certificate, eligibility, sort])
  const activeFilters = [
    ...(query.trim() ? [{ label: `Search: ${query.trim()}`, clear: () => setQuery('') }] : []),
    ...(country ? [{ label: country, clear: () => setCountry('') }] : []),
    ...(region ? [{ label: region, clear: () => setRegion('') }] : []),
    ...(continent ? [{ label: continent, clear: () => setContinent('') }] : []),
    ...(category ? [{ label: category, clear: () => setCategory('') }] : []),
    ...(pricing ? [{ label: pricing === 'free' ? 'Verified free' : pricing === 'paid' ? 'Paid' : 'Price unverified', clear: () => setPricing('') }] : []),
    ...(difficulty ? [{ label: difficulty, clear: () => setDifficulty('') }] : []),
    ...(datePreset !== 'Any date' ? [{
      label: datePreset === 'Custom range' ? `Dates: ${from || '…'} – ${to || '…'}` : datePreset,
      clear: () => { setDatePreset('Any date'); setFrom(''); setTo('') },
    }] : []),
    ...(eligibility ? [{ label: eligibility === 'students' ? 'Students' : eligibility === 'professionals' ? 'Professionals' : 'No restrictions stated', clear: () => setEligibility('') }] : []),
    ...(closingSoon ? [{ label: 'Closing soon', clear: () => setClosingSoon(false) }] : []),
    ...(beginner ? [{ label: 'Beginner friendly', clear: () => setBeginner(false) }] : []),
    ...(certificate ? [{ label: 'Certificate available', clear: () => setCertificate(false) }] : []),
    ...(savedOnly ? [{ label: 'Saved events', clear: () => setSavedOnly(false) }] : []),
  ]
  const activeFilterCount = activeFilters.length
  const advancedFilterCount = [country, region, continent, difficulty, eligibility, certificate, datePreset === 'Custom range' ? 'custom' : ''].filter(Boolean).length

  const lastFilterKey = useRef('')
  useEffect(() => {
    const controller = new AbortController()
    const requestedPage = lastFilterKey.current === filterKey ? page : 1
    if (lastFilterKey.current !== filterKey) {
      lastFilterKey.current = filterKey
      if (page !== 1) setPage(1)
    }
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError('')
      const params = new URLSearchParams()
      params.set('page', String(requestedPage))
      if (query.trim()) params.set('search', query.trim())
      if (country) params.set('country', country)
      if (continent) params.set('continent', continent)
      if (region) params.set('region', region)
      if (category) params.set('category', category)
      if (pricing) params.set('price', pricing)
      if (difficulty) params.set('difficulty', difficulty)
      if (sort !== 'upcoming') params.set('sort', sort)
      const range = datePreset === 'Custom range'
        ? { from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined, to: to ? new Date(`${to}T23:59:59`).toISOString() : undefined }
        : localDateRange(datePreset)
      if (range.from) params.set('from', range.from)
      if (range.to) params.set('to', range.to)
      if (closingSoon) params.set('closingSoon', 'true')
      if (beginner) params.set('beginnerFriendly', 'true')
      if (certificate) params.set('certificateAvailable', 'true')
      if (eligibility) params.set('eligibility', eligibility)
      try {
        const response = await apiFetch(`/api/events?${params}`, { signal: controller.signal })
        const payload = await readApiResponse<{ events: Event[]; hasMore: boolean; error?: string }>(response)
        if (!response.ok) throw new Error(payload.error || 'Unable to load events.')
        setEvents((current: Event[]) => requestedPage === 1 ? payload.events : [...current, ...payload.events])
        setHasMore(payload.hasMore)
      } catch (requestError) {
        if (requestError instanceof DOMException && requestError.name === 'AbortError') return
        setEvents([])
        setError(requestError instanceof Error ? requestError.message : 'Unable to load events.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 250)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [filterKey, page, lastFilterKey])

  const activeSourceCount = useMemo(() => coverage.sources.filter((source) => source.status === 'succeeded').length, [coverage.sources])
  const visibleEvents = useMemo(() => savedOnly ? events.filter((event) => saved.has(event._id)) : events, [events, saved, savedOnly])

  async function toggleSaved(id: string) {
    const removing = saved.has(id)
    if (user) {
      try {
        await apiRequest(`/api/users/me/saved/${id}`, { method: removing ? 'DELETE' : 'POST', body: removing ? undefined : '{}' })
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Could not update saved events.')
        window.setTimeout(() => setNotice(''), 4000)
        return
      }
    }
    setSaved((previous) => {
      const next = new Set(previous)
      next.has(id) ? next.delete(id) : next.add(id)
      if (!user) localStorage.setItem('eventsphere:saved', JSON.stringify([...next]))
      return next
    })
    setNotice(removing ? 'Removed from saved workshops.' : 'Workshop saved to your list.')
    window.setTimeout(() => setNotice(''), 3000)
  }

  async function markRegistered(id: string) {
    if (user) {
      try {
        await apiRequest(`/api/events/${id}/register`, { method: 'POST', body: JSON.stringify({ externallyConfirmed: true }) })
      } catch (requestError) {
        setNotice(requestError instanceof Error ? requestError.message : 'Could not record this registration.')
        window.setTimeout(() => setNotice(''), 5000)
        return
      }
    }
    setRegistered((previous) => {
      const next = new Set(previous)
      next.add(id)
      if (!user) localStorage.setItem('eventsphere:registered', JSON.stringify([...next]))
      return next
    })
    setNotice(user
      ? 'External registration recorded based on your confirmation; onlineworkshop.in did not submit the organiser registration.'
      : 'Registration marked in this browser based on your confirmation. Sign in to sync registration tracking.')
    window.setTimeout(() => setNotice(''), 5000)
  }

  async function shareEvent(event: Event) {
    const eventUrl = new URL(`/events/${event._id}`, window.location.origin).toString()
    try {
      if (navigator.share) await navigator.share({ title: event.title, text: `${event.title} — online workshop`, url: eventUrl })
      else {
        await navigator.clipboard.writeText(eventUrl)
        setNotice('Workshop link copied to clipboard.')
        window.setTimeout(() => setNotice(''), 3500)
      }
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === 'AbortError') return
      setNotice('Could not share this event from this browser.')
      window.setTimeout(() => setNotice(''), 4000)
    }
  }

  function downloadCalendar(event: Event) {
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

  function clearFilters() {
    setQuery('')
    setCountry('')
    setContinent('')
    setRegion('')
    setCategory('')
    setPricing('')
    setDifficulty('')
    setSort('upcoming')
    setDatePreset('Any date')
    setFrom('')
    setTo('')
    setClosingSoon(false)
    setBeginner(false)
    setCertificate(false)
    setEligibility('')
    setSavedOnly(false)
  }

  return (
    <main className="app">
      <SiteHeader
        savedCount={saved.size}
        savedOnly={savedOnly}
        onToggleSavedOnly={() => setSavedOnly((value) => !value)}
      />

      <header className="hero" id="discover">
        <div className="hero-shell">
          <div className="hero-copy-block">
            <div className="eyebrow">
              <span className="eyebrow-dot" />
              <span>Your Free Hour, Well Spent.</span>
              {totalCatalogEvents > 0 && (
                <span className="eyebrow-count">{totalCatalogEvents} upcoming online</span>
              )}
            </div>
            <h1>
              Discover.<br /><em>Learn. Grow.</em>
            </h1>
            <p className="hero-copy">
              Find quality online workshops, webinars, technical talks, and AMAs from the people and organisations doing the work.
            </p>
            <form
              className="search-wrap"
              onSubmit={(event) => {
                event.preventDefault()
                document.getElementById('events')?.scrollIntoView({ behavior: 'smooth' })
              }}
            >
              <Search size={18} className="search-icon" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search workshops, skills, or organisers…"
                aria-label="Search online workshops"
              />
              {query && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                >
                  <X size={15} />
                </button>
              )}
              <button type="submit" className="search-submit">
                <span>Explore</span>
                <ArrowRight size={15} />
              </button>
            </form>

            <div className="hero-topics" aria-label="Popular topics">
              <span>Popular:</span>
              {popularTopics.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  className={category === topic ? 'is-selected' : ''}
                  onClick={() => {
                    setCategory(category === topic ? '' : topic)
                    document.getElementById('events')?.scrollIntoView({ behavior: 'smooth' })
                  }}
                >
                  {topic}
                </button>
              ))}
            </div>

            <div className="hero-assurances">
              <span><ShieldCheck size={15} /> Clear pricing &amp; organiser details</span>
              <span><Globe2 size={15} /> Converted to {preferredTimeZone}</span>
            </div>
          </div>

          <aside className="hero-visual" aria-label="Featured upcoming workshop">
            {spotlightEvent ? (
              <div className="hero-spotlight-card">
                <div className="hero-spotlight-top">
                  <span className="spotlight-kicker">NEXT UPCOMING SESSION</span>
                  <span className={`free-badge price-${spotlightEvent.priceStatus}`}>
                    {spotlightEvent.priceStatus === 'verified_free' ? 'Verified free' : spotlightEvent.priceStatus === 'paid' ? 'Paid' : 'Price unverified'}
                  </span>
                </div>
                <Link to={`/events/${spotlightEvent._id}`} className="hero-spotlight-cover">
                  <EventCover src={spotlightEvent.cover} title={spotlightEvent.title} category={spotlightEvent.category} />
                </Link>
                <div className="hero-spotlight-body">
                  <span className="hero-spotlight-cat">{spotlightEvent.category}</span>
                  <h3>
                    <Link to={`/events/${spotlightEvent._id}`}>{spotlightEvent.title}</Link>
                  </h3>
                  <div className="hero-spotlight-meta">
                    <span><CalendarDays size={13} /> {localEventTime(spotlightEvent.startAt, spotlightEvent.timeZone, preferredTimeZone).local}</span>
                    <span><Globe2 size={13} /> {spotlightEvent.organizer} · {spotlightEvent.organizerCountry}</span>
                  </div>
                  <div className="hero-spotlight-actions">
                    <Link className="spotlight-details-link" to={`/events/${spotlightEvent._id}`}>
                      View details <ArrowRight size={13} />
                    </Link>
                    <a className="spotlight-register-btn" href={spotlightEvent.registrationUrl} target="_blank" rel="noreferrer">
                      Register <ExternalLink size={12} />
                    </a>
                  </div>
                </div>
                <div className="hero-spotlight-stats">
                  <div><strong>{coverage.countries.length}</strong><span>Countries</span></div>
                  <div><strong>{totalCatalogEvents}</strong><span>Workshops</span></div>
                  <div><strong>100%</strong><span>Online</span></div>
                </div>
              </div>
            ) : (
              <div className="coverage-panel">
                <div className="coverage-card-top">
                  <span>CURATED INDEX</span>
                  <span className={`coverage-live ${activeSourceCount ? 'is-connected' : 'is-empty'}`}>
                    <i />
                    {activeSourceCount ? 'Live & synced' : coverage.sources.length ? 'Listings active' : 'Ready for sources'}
                  </span>
                </div>
                <div className="coverage-editorial-lead">
                  <strong>
                    {coverage.sources.length
                      ? `${coverage.sources.length} verified source${coverage.sources.length === 1 ? '' : 's'} represented`
                      : 'A world of opportunity awaits'}
                  </strong>
                  <p>
                    {activeSourceCount
                      ? 'Every session is reviewed, online-only, and displayed in your local time.'
                      : coverage.sources.length
                        ? 'Verified listings are live; scheduled background sync is paused.'
                        : 'Only reviewed organiser submissions and authorised feeds appear here.'}
                  </p>
                </div>
                <div className="coverage-card-stats">
                  <div><strong>{coverage.countries.length}</strong><span>Countries</span></div>
                  <div><strong>{activeSourceCount}/{coverage.sources.length}</strong><span>Synced</span></div>
                  <div><strong>100%</strong><span>Online</span></div>
                </div>
                <div className="coverage-panel-foot">
                  <span><Globe2 size={13} /> Global online access</span>
                  <span><ShieldCheck size={13} /> Pricing verified</span>
                </div>
              </div>
            )}
          </aside>
        </div>
        <p className="coverage-note">Listings reflect connected and reviewed sources. We do not claim exhaustive global coverage.</p>
      </header>

      <section className="content" id="categories">
        <div className="section-head">
          <div>
            <div className="section-kicker">FIND YOUR NEXT THING</div>
            <h2 className="section-title">Explore by interest</h2>
            <p className="section-sub">Practical learning, organised around what you care about.</p>
          </div>
          <Link className="category-expand" to="/categories">
            Browse all categories <ArrowRight size={14} />
          </Link>
        </div>

        <div className="categories">
          {availableCategories.slice(0, 6).map((item, index) => {
            const Icon = categoryIcon[index % categoryIcon.length]
            return (
              <button
                key={item.name}
                type="button"
                className={`category ${category === item.name ? 'selected' : ''}`}
                onClick={() => setCategory(category === item.name ? '' : item.name)}
              >
                <span className="cat-icon"><Icon size={18} /></span>
                <span className="cat-name">{item.name}</span>
                {typeof item.workshopCount === 'number' && (
                  <span className="cat-count">
                    {item.workshopCount} {item.workshopCount === 1 ? 'session' : 'sessions'}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <WorkshopHighlights />

        <div className="discovery-toolbar" id="events">
          <div className="section-head event-heading">
            <div>
              <h2 className="section-title">{savedOnly ? 'Saved workshops' : 'Upcoming online workshops'}</h2>
              <p className="section-sub">Only approved, upcoming online workshops are shown in your local time zone.</p>
            </div>
            <div className="event-tools">
              <label className="sort-control">
                <span>Sort</span>
                <select value={sort} onChange={(event) => setSort(event.target.value as 'upcoming' | 'newest')}>
                  <option value="upcoming">Upcoming first</option>
                  <option value="newest">Recently added</option>
                </select>
              </label>
              <div className="layout-toggle" role="group" aria-label="Event layout">
                <button
                  type="button"
                  aria-label="Grid view"
                  aria-pressed={eventLayout === 'grid'}
                  className={eventLayout === 'grid' ? 'selected' : ''}
                  onClick={() => setEventLayout('grid')}
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={eventLayout === 'list'}
                  className={eventLayout === 'list' ? 'selected' : ''}
                  onClick={() => setEventLayout('list')}
                >
                  <List size={15} />
                </button>
              </div>
              <span className="result-count">
                {loading ? 'Loading…' : `${visibleEvents.length} ${visibleEvents.length === 1 ? 'workshop' : 'workshops'}`}
              </span>
            </div>
          </div>

          <div className="filter-bar">
            <div className="quick-filters" aria-label="Quick filters">
              <button
                type="button"
                className={datePreset === 'Today' ? 'active' : ''}
                onClick={() => setDatePreset(datePreset === 'Today' ? 'Any date' : 'Today')}
              >
                <CalendarDays size={13} /> Today
              </button>
              <button
                type="button"
                className={datePreset === 'This week' ? 'active' : ''}
                onClick={() => setDatePreset(datePreset === 'This week' ? 'Any date' : 'This week')}
              >
                <Clock3 size={13} /> This week
              </button>
              <button
                type="button"
                className={pricing === 'free' ? 'active' : ''}
                onClick={() => setPricing(pricing === 'free' ? '' : 'free')}
              >
                <ShieldCheck size={13} /> Verified free
              </button>
              <button
                type="button"
                className={closingSoon ? 'active' : ''}
                onClick={() => setClosingSoon((value) => !value)}
              >
                <Clock3 size={13} /> Closing soon
              </button>
              <button
                type="button"
                className={beginner ? 'active' : ''}
                onClick={() => setBeginner((value) => !value)}
              >
                <GraduationCap size={13} /> Beginner friendly
              </button>
            </div>

            <div className="filter-bar-controls">
              <select
                aria-label="Filter by category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">All categories</option>
                {[...new Set([...availableCategories.map((item) => item.name), ...coverage.categories])].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>

              <select
                aria-label="Filter by price"
                value={pricing}
                onChange={(event) => setPricing(event.target.value)}
              >
                <option value="">All prices</option>
                <option value="free">Verified free</option>
                <option value="paid">Paid</option>
                <option value="unverified">Price unverified</option>
              </select>

              <button
                type="button"
                className={`more-filters-btn ${advancedFiltersOpen || advancedFilterCount > 0 ? 'is-active' : ''}`}
                aria-expanded={advancedFiltersOpen}
                onClick={() => setAdvancedFiltersOpen((open) => !open)}
              >
                <SlidersHorizontal size={14} />
                <span>Filters</span>
                {advancedFilterCount > 0 && <span className="filter-badge-count">{advancedFilterCount}</span>}
                <ChevronDown size={14} className={advancedFiltersOpen ? 'rotated' : ''} />
              </button>

              {activeFilterCount > 0 && (
                <button type="button" className="clear-filters" onClick={clearFilters}>
                  Reset ({activeFilterCount})
                </button>
              )}
            </div>
          </div>

          {advancedFiltersOpen && (
            <div className="filter-panel" aria-label="Advanced workshop filters">
              <div className="filters">
                <label>
                  Organizer country
                  <select value={country} onChange={(event) => setCountry(event.target.value)}>
                    <option value="">All countries</option>
                    {coverage.countries.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                </label>
                <label>
                  Region
                  <select value={region} onChange={(event) => setRegion(event.target.value)}>
                    <option value="">All regions</option>
                    {coverage.regions.map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                <label>
                  Continent
                  <select value={continent} onChange={(event) => setContinent(event.target.value)}>
                    <option value="">All continents</option>
                    {continents.map((item) => <option key={item}>{item}</option>)}
                    {coverage.continents.filter((item) => !continents.includes(item)).map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                <label>
                  Difficulty
                  <select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}>
                    <option value="">All levels</option>
                    <option>Beginner</option>
                    <option>Intermediate</option>
                    <option>Advanced</option>
                  </select>
                </label>
                <label>
                  When
                  <select value={datePreset} onChange={(event) => setDatePreset(event.target.value)}>
                    {dateOptions.map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                {datePreset === 'Custom range' && (
                  <div className="date-range">
                    <label>From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
                    <label>To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
                  </div>
                )}
                <label>
                  Eligibility
                  <select value={eligibility} onChange={(event) => setEligibility(event.target.value)}>
                    <option value="">Any eligibility</option>
                    <option value="students">Students eligible</option>
                    <option value="professionals">Professionals eligible</option>
                    <option value="none">No restrictions stated</option>
                  </select>
                </label>
                <label className="check-filter">
                  <input type="checkbox" checked={certificate} onChange={(event) => setCertificate(event.target.checked)} />
                  Certificate available
                </label>
              </div>
            </div>
          )}

          {activeFilters.length > 0 && (
            <div className="active-filters" aria-label="Active filters">
              <span>Active:</span>
              {activeFilters.map((filter, index) => (
                <button
                  type="button"
                  className="active-filter-chip"
                  key={`${filter.label}-${index}`}
                  onClick={filter.clear}
                >
                  {filter.label}
                  <X size={12} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>

        {error && <div className="notice error-notice" role="alert">{error}</div>}

        {loading && page === 1 ? (
          <div className={`events ${eventLayout === 'list' ? 'events-list' : ''}`}>
            {[1, 2, 3, 4, 5, 6].map((number) => (
              <div className="skeleton-card" key={number}>
                <div className="skeleton-cover" />
                <div className="skeleton-body">
                  <div className="skeleton-line short" />
                  <div className="skeleton-line title" />
                  <div className="skeleton-line" />
                  <div className="skeleton-line medium" />
                </div>
              </div>
            ))}
          </div>
        ) : visibleEvents.length === 0 && !error ? (
          <div className={`empty-state ${coverage.sources.length === 0 ? 'empty-source-state' : ''}`}>
            <div className="empty-icon">{coverage.sources.length === 0 ? <Globe2 size={24} /> : <Search size={24} />}</div>
            <span className="empty-kicker">
              {coverage.sources.length === 0 ? 'THE NETWORK IS JUST GETTING STARTED' : 'NO MATCHING WORKSHOPS'}
            </span>
            <h2>
              {savedOnly
                ? 'No saved workshops in these results'
                : coverage.sources.length === 0
                  ? 'New learning opportunities are on the way.'
                  : 'No workshops match these filters yet.'}
            </h2>
            <p>
              {savedOnly
                ? 'Save a workshop from Explore and it will be waiting here.'
                : coverage.sources.length === 0
                  ? 'There are no connected event sources yet. Organisers can submit online workshops for review. We never fill the feed with made-up listings.'
                  : 'Try clearing a filter or broadening your search. Only approved upcoming online workshops are shown.'}
            </p>
            {coverage.sources.length === 0 ? (
              <Link className="empty-action" to="/signup">Join as an organiser <ArrowRight size={14} /></Link>
            ) : (
              <button type="button" className="empty-action" onClick={clearFilters}>Clear all filters <ArrowRight size={14} /></button>
            )}
          </div>
        ) : (
          <div className={`events ${eventLayout === 'list' ? 'events-list' : ''}`}>
            {visibleEvents.map((event) => {
              const times = localEventTime(event.startAt, event.timeZone, preferredTimeZone)
              const deadline = event.deadline ? new Date(event.deadline).toLocaleDateString() : null
              const isSaved = saved.has(event._id)
              const isRegistered = registered.has(event._id)
              const scopeLabel = event.participantCountries.length
                ? event.participantCountries.slice(0, 2).join(', ') + (event.participantCountries.length > 2 ? ` +${event.participantCountries.length - 2}` : '')
                : event.participantScope === 'global'
                  ? 'Open worldwide'
                  : event.participantScope === 'international'
                    ? 'International'
                    : event.participantScope === 'country'
                      ? 'Country-limited'
                      : 'Check eligibility'

              return (
                <article className="event-card" key={event._id}>
                  <div className="cover">
                    <Link to={`/events/${event._id}`} className="cover-link" aria-label={event.title}>
                      <EventCover src={event.cover} title={event.title} category={event.category} />
                    </Link>
                    <span className={`free-badge price-${event.priceStatus}`}>
                      {event.priceStatus === 'verified_free' ? 'Verified free' : event.priceStatus === 'paid' ? 'Paid' : 'Price unverified'}
                    </span>
                    <button
                      type="button"
                      className={`save-floating ${isSaved ? 'is-saved' : ''}`}
                      onClick={() => void toggleSaved(event._id)}
                      aria-label={isSaved ? 'Remove from saved workshops' : 'Save workshop'}
                      title={isSaved ? 'Saved' : 'Save workshop'}
                    >
                      <Bookmark size={15} fill={isSaved ? 'currentColor' : 'none'} />
                    </button>
                  </div>

                  <div className="card-body">
                    <div className="card-meta">
                      <span className="category-pill">{event.category}</span>
                      <div className="card-meta-right">
                        {event.sponsored && <span className="sponsored-label">Sponsored</span>}
                        {event.difficulty && <span className="meta-tag">{event.difficulty}</span>}
                        {event.durationMinutes && <span className="meta-tag">{event.durationMinutes} min</span>}
                      </div>
                    </div>

                    <h3><Link to={`/events/${event._id}`}>{event.title}</Link></h3>
                    {event.description && <p className="card-description">{event.description}</p>}

                    <div className="card-facts-compact">
                      <div className="card-fact-row" title={`Organizer time (${event.timeZone}): ${times.original}`}>
                        <CalendarDays size={14} />
                        <div>
                          <span className="fact-primary">{times.local}</span>
                          {event.timeZone !== preferredTimeZone && (
                            <span className="fact-secondary">{times.original} ({event.timeZone})</span>
                          )}
                        </div>
                      </div>
                      <div className="card-fact-row">
                        <span className="organizer-avatar">{event.organizer.slice(0, 2).toUpperCase()}</span>
                        <div className="fact-inline">
                          <span className="fact-primary">{event.organizer}</span>
                          <span className="fact-dot">·</span>
                          <span className="fact-secondary">{event.organizerCountry} · {scopeLabel}</span>
                        </div>
                      </div>
                      {(deadline || event.platform || event.certificateAvailable) && (
                        <div className="card-pills-row">
                          {event.platform && <span className="mini-chip">{event.platform}</span>}
                          {deadline && <span className="mini-chip">By {deadline}</span>}
                          {event.certificateAvailable && <span className="mini-chip">Certificate</span>}
                        </div>
                      )}
                    </div>

                    <div className="card-footer">
                      <div className="card-actions">
                        <Link className="details-btn" to={`/events/${event._id}`}>Details</Link>
                        <a className="register-btn" href={event.registrationUrl} target="_blank" rel="noreferrer">
                          <span>Register</span>
                          <ExternalLink size={13} />
                        </a>
                      </div>
                      <div className="card-utility-actions">
                        <button
                          type="button"
                          className="utility-icon-btn"
                          onClick={() => downloadCalendar(event)}
                          title="Add to calendar (.ics)"
                          aria-label="Download calendar file"
                        >
                          <ArrowDownToLine size={14} />
                        </button>
                        <button
                          type="button"
                          className="utility-icon-btn"
                          onClick={() => void shareEvent(event)}
                          title="Share workshop"
                          aria-label="Share workshop"
                        >
                          <Share2 size={14} />
                        </button>
                        <button
                          type="button"
                          className={`utility-check-btn ${isRegistered ? 'is-registered' : ''}`}
                          onClick={() => void markRegistered(event._id)}
                          disabled={isRegistered}
                          title={isRegistered ? 'Marked as registered' : 'Confirm you registered on organiser site'}
                        >
                          <Check size={13} />
                          <span>{isRegistered ? 'Registered' : 'I registered'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}

        {!loading && hasMore && !savedOnly && (
          <div className="load-more">
            <button type="button" onClick={() => setPage((value) => value + 1)}>
              Load more workshops <ArrowRight size={14} />
            </button>
          </div>
        )}

        <section className="how-it-works">
          <div className="section-head">
            <div>
              <p className="section-kicker">A BETTER WAY TO FIND YOUR NEXT SESSION</p>
              <h2 className="section-title">Learning, without the hunt.</h2>
              <p className="section-sub">From discovery to registration in three simple steps.</p>
            </div>
          </div>
          <div className="how-it-works-grid">
            <article><span>01</span><h3>Find your focus</h3><p>Search by skill, category, level, price, or date.</p></article>
            <article><span>02</span><h3>Choose with confidence</h3><p>Check the schedule, organiser, pricing status, and learning details.</p></article>
            <article><span>03</span><h3>Learn your way</h3><p>Register directly with the organiser and join online from wherever you are.</p></article>
          </div>
        </section>

        <NewsletterSection />

        <section className="source-section" id="sources">
          <div className="source-disclosure-bar">
            <div className="source-disclosure-summary">
              <span className={`coverage-live ${activeSourceCount ? 'is-connected' : 'is-empty'}`}><i /></span>
              <div>
                <strong>Source transparency &amp; sync status</strong>
                <span>
                  {coverage.sources.length === 0
                    ? 'No external RSS feeds configured yet'
                    : `${coverage.sources.length} source${coverage.sources.length === 1 ? '' : 's'} · ${coverage.countries.length} countries represented · ${activeSourceCount} active sync`}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="details-btn source-toggle-btn"
              aria-expanded={sourcesExpanded}
              onClick={() => setSourcesExpanded((open) => !open)}
            >
              <span>{sourcesExpanded ? 'Hide details' : 'View sync details'}</span>
              <ChevronDown size={14} className={sourcesExpanded ? 'rotated' : ''} />
            </button>
          </div>

          {sourcesExpanded && (
            coverage.sources.length === 0 ? (
              <p className="section-sub source-empty-copy">No sources configured. Add trusted RSS feed endpoints to <code>EVENT_RSS_FEEDS</code>.</p>
            ) : (
              <div className="source-list">
                {coverage.sources.map((source) => (
                  <div className="source-row" key={`${source.name}-${source.country}`}>
                    <span
                      className="source-status-dot"
                      data-status={source.status === 'succeeded' ? 'ok' : source.status === 'failed' ? 'failed' : source.status === 'curated import' ? 'curated' : 'pending'}
                    />
                    <strong>{source.name}</strong>
                    <span>{source.country} · {source.continent}</span>
                    <span className="source-status-label">
                      {source.status === 'curated import' ? 'Curated import · not auto-synced' : source.status}
                    </span>
                    {source.error && <span className="source-error">{source.error}</span>}
                  </div>
                ))}
              </div>
            )
          )}
        </section>
      </section>

      {notice && (
        <div className="toast-banner" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}>
            <X size={14} />
          </button>
        </div>
      )}

      <SiteFooter />
    </main>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<DiscoveryScreen />} />
          <Route path="/explore" element={<DiscoveryScreen />} />
          <Route path="/categories" element={<CategoriesScreen />} />
          <Route path="/about" element={<AboutScreen />} />
          <Route path="/login" element={<AuthScreen />} />
          <Route path="/admin/login" element={<AuthScreen adminOnly />} />
          <Route path="/signup" element={<AuthScreen />} />
          <Route path="/forgot-password" element={<AuthScreen />} />
          <Route path="/reset-password" element={<AuthScreen />} />
          <Route path="/events/:id" element={<EventDetailsScreen />} />
          <Route path="/submit" element={<ProtectedRoute role="organizer"><EventSubmissionScreen /></ProtectedRoute>} />
          <Route path="/organizer" element={<ProtectedRoute role="organizer"><OrganizerDashboardScreen /></ProtectedRoute>} />
          <Route path="/profile" element={<ProtectedRoute><ProfileScreen /></ProtectedRoute>} />
          <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/dashboard" element={<ProtectedRoute role="admin"><AdminEventManagementScreen /></ProtectedRoute>} />
          <Route path="/admin/users" element={<ProtectedRoute role="admin"><AdminUsersScreen /></ProtectedRoute>} />
          <Route path="/admin/categories" element={<ProtectedRoute role="admin"><AdminCategoriesScreen /></ProtectedRoute>} />
          <Route path="/admin/sources" element={<ProtectedRoute role="admin"><AdminScreen /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </ThemeProvider>
  )
}
