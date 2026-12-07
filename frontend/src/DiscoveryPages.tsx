import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, BrainCircuit, BriefcaseBusiness, CalendarDays, ChartNoAxesCombined, GraduationCap, Leaf, LoaderCircle, Palette, Rocket, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { apiRequest } from './auth'
import { apiFetch } from './api'
import { readApiResponse } from './api-response'
import { EventCover } from './EventCover'
import { SiteFooter, SiteHeader } from './Layout'

type Category = { _id: string; name: string; slug: string; description?: string; icon?: string; workshopCount: number }
type Workshop = { _id: string; title: string; description?: string; organizer: string; category: string; startAt: string; timeZone: string; cover?: string; priceStatus: string; sponsored?: boolean }

const categoryIcon: Record<string, typeof BrainCircuit> = {
  brain: BrainCircuit, megaphone: ChartNoAxesCombined, briefcase: BriefcaseBusiness, palette: Palette,
  chart: ChartNoAxesCombined, rocket: Rocket, 'graduation-cap': GraduationCap, leaf: Leaf,
}

export function CategoriesScreen() {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/api/categories', { signal: controller.signal }).then(async (response) => {
      const body = await readApiResponse<{ categories: Category[]; error?: string }>(response)
      if (!response.ok) throw new Error(body.error || 'Unable to load categories.')
      return body.categories as Category[]
    }).then(setCategories).catch((requestError) => {
      if (requestError instanceof DOMException && requestError.name === 'AbortError') return
      setError(requestError instanceof Error ? requestError.message : 'Unable to load categories.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  return (
    <main className="discovery-subpage">
      <SiteHeader />
      <header className="subpage-hero">
        <p className="section-kicker">LEARN WHAT MOVES YOU</p>
        <h1>Explore workshops<br /><span>by category.</span></h1>
        <p>Browse practical online sessions across the subjects shaping work and life.</p>
      </header>
      <section className="category-directory">
        {error && <div className="form-message form-error" role="alert">{error}</div>}
        {loading ? (
          <div className="route-loading"><LoaderCircle className="spin" />Loading categories…</div>
        ) : categories.length === 0 ? (
          <div className="empty-state"><h2>No categories are available</h2><p>Categories will appear here when the service is connected.</p></div>
        ) : (
          <div className="category-directory-grid">
            {categories.map((item) => {
              const Icon = categoryIcon[item.icon || ''] || Sparkles
              return (
                <Link to={`/explore?category=${encodeURIComponent(item.name)}`} className="category-directory-card" key={item._id}>
                  <span className="category-directory-icon"><Icon size={20} /></span>
                  <strong>{item.name}</strong>
                  <p>{item.description || 'Discover upcoming online workshops in this topic.'}</p>
                  <div className="category-directory-foot">
                    <span className="category-workshop-count">{item.workshopCount} upcoming {item.workshopCount === 1 ? 'workshop' : 'workshops'}</span>
                    <span className="category-directory-link">Explore <ArrowRight size={14} /></span>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </section>
      <SiteFooter />
    </main>
  )
}

export function AboutScreen() {
  return (
    <main className="discovery-subpage">
      <SiteHeader />
      <header className="subpage-hero">
        <p className="section-kicker">ABOUT ONLINEWORKSHOP.IN</p>
        <h1>Your Free Hour,<br /><span>Well Spent.</span></h1>
        <p>We bring online workshops and webinars into one searchable place, so learners can spend less time looking and more time learning.</p>
      </header>
      <section className="about-principles">
        <article><span>01</span><h2>Discover with clarity</h2><p>Search upcoming online sessions by topic, date, skill level, and price. Workshop times are shown in your local time zone.</p></article>
        <article><span>02</span><h2>Know what you’re joining</h2><p>Listings link to the original organiser and registration page. Free, paid, and unverified pricing are clearly distinguished.</p></article>
        <article><span>03</span><h2>Trust the review process</h2><p>Organiser submissions stay private until an administrator reviews and approves them. Offline events and invented listings are excluded.</p></article>
      </section>
      <div className="about-actions">
        <Link className="nav-cta" to="/explore">Explore workshops <ArrowRight size={14} /></Link>
        <Link className="details-btn" to="/signup?role=organizer">Join as an organiser</Link>
      </div>
      <SiteFooter />
    </main>
  )
}

export function WorkshopHighlights() {
  const [featured, setFeatured] = useState<Workshop[]>([])
  const [editorsPicks, setEditorsPicks] = useState<Workshop[]>([])
  const [freeWorkshops, setFreeWorkshops] = useState<Workshop[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const [featuredResponse, picksResponse, freeResponse] = await Promise.all([
          apiFetch('/api/events?featured=true&limit=3', { signal: controller.signal }),
          apiFetch('/api/events?editorsPick=true&limit=3', { signal: controller.signal }),
          apiFetch('/api/events?price=free&limit=3', { signal: controller.signal }),
        ])
        const [featuredBody, picksBody, freeBody] = await Promise.all([
          readApiResponse<{ events: Workshop[]; error?: string }>(featuredResponse),
          readApiResponse<{ events: Workshop[]; error?: string }>(picksResponse),
          readApiResponse<{ events: Workshop[]; error?: string }>(freeResponse),
        ])
        if (!featuredResponse.ok || !picksResponse.ok || !freeResponse.ok) throw new Error(featuredBody.error || picksBody.error || freeBody.error || 'Unable to load featured workshops.')
        setFeatured(featuredBody.events)
        setEditorsPicks(picksBody.events)
        setFreeWorkshops(freeBody.events)
      } catch (requestError) {
        if (requestError instanceof DOMException && requestError.name === 'AbortError') return
        setError(requestError instanceof Error ? requestError.message : 'Unable to load featured workshops.')
      }
    }
    void load()
    return () => controller.abort()
  }, [])

  function collection(title: string, subtitle: string, workshops: Workshop[], badge: string) {
    if (!workshops.length) return null
    return (
      <section className="highlight-collection">
        <div className="section-head">
          <div>
            <p className="section-kicker">{badge}</p>
            <h2 className="section-title">{title}</h2>
            <p className="section-sub">{subtitle}</p>
          </div>
          <Link className="view-all" to="/explore">Explore all <ArrowRight size={14} /></Link>
        </div>
        <div className="highlight-grid">
          {workshops.map((workshop) => (
            <Link className="highlight-card" to={`/events/${workshop._id}`} key={workshop._id}>
              <div className="highlight-card-cover">
                <EventCover src={workshop.cover} title={workshop.title} category={workshop.category} />
                <span className={`free-badge price-${workshop.priceStatus}`}>
                  {workshop.priceStatus === 'verified_free' ? 'Verified free' : workshop.priceStatus === 'paid' ? 'Paid' : 'Unverified'}
                </span>
              </div>
              <div className="highlight-card-body">
                <div className="highlight-card-top">
                  <span className="highlight-category">{workshop.category}</span>
                  {workshop.sponsored && <span className="sponsored-label">Sponsored</span>}
                </div>
                <strong>{workshop.title}</strong>
                <span className="highlight-organizer">{workshop.organizer}</span>
                <small>
                  <CalendarDays size={13} />
                  {new Date(workshop.startAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                </small>
              </div>
            </Link>
          ))}
        </div>
      </section>
    )
  }

  return (
    <>
      {error && <div className="form-message form-error" role="alert">{error}</div>}
      {collection('Featured workshops', 'Selected upcoming online workshops.', featured, 'FEATURED')}
      {collection('Free workshops', 'Verified-free sessions, checked against organiser pricing.', freeWorkshops, 'VERIFIED FREE')}
      {collection('Editor’s picks', 'Worth setting aside an hour for.', editorsPicks, 'CURATED')}
    </>
  )
}

export function NewsletterSection() {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await apiRequest('/api/newsletter', { method: 'POST', body: JSON.stringify({ email }) })
      setMessage(result.message)
      setEmail('')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save your subscription.')
    } finally { setBusy(false) }
  }

  return (
    <section className="newsletter-section">
      <div>
        <p className="section-kicker">A LITTLE LEARNING IN YOUR INBOX</p>
        <h2>Make your next hour count.</h2>
        <p>Join the workshop updates list. We’ll only send email once delivery is configured.</p>
      </div>
      <form onSubmit={subscribe}>
        <label className="sr-only" htmlFor="newsletter-email">Email address</label>
        <input id="newsletter-email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
        <button type="submit" disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={15} /> : null}
          {busy ? 'Saving…' : 'Join updates'}
          <ArrowRight size={14} />
        </button>
        {message && <p className="newsletter-message" role="status">{message}</p>}
        {error && <p className="newsletter-error" role="alert">{error}</p>}
      </form>
    </section>
  )
}
