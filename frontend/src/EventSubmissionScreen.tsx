import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, LoaderCircle, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { apiRequest } from './auth'
import { localDateTimeToIso } from './date-time'
import { SiteFooter, SiteHeader } from './Layout'

function formValue(data:FormData,name:string) {
  const value=data.get(name)
  return typeof value==='string'?value.trim():''
}

export function EventSubmissionScreen() {
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form=event.currentTarget
    const data=new FormData(form)
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const startAt=formValue(data,'startAt')
      const endAt=formValue(data,'endAt')
      const deadline=formValue(data,'deadline')
      const timeZone=formValue(data,'timeZone')
      const scope=formValue(data,'participantScope')
      const participantCountries=formValue(data,'participantCountries').split(',').map(country=>country.trim()).filter(Boolean)
      await apiRequest('/api/events',{method:'POST',body:JSON.stringify({
        title:formValue(data,'title'),
        description:formValue(data,'description')||undefined,
        organizer:formValue(data,'organizer'),
        organizerCountry:formValue(data,'organizerCountry'),
        organizerRegion:formValue(data,'organizerRegion')||undefined,
        continent:formValue(data,'continent'),
        participantCountries:participantCountries.length?participantCountries:undefined,
        participantScope:scope==='unspecified'?undefined:scope,
        category:formValue(data,'category'),
        startAt:localDateTimeToIso(startAt,timeZone),
        endAt:endAt?localDateTimeToIso(endAt,timeZone):undefined,
        deadline:deadline?localDateTimeToIso(deadline,timeZone):undefined,
        timeZone,
        platform:formValue(data,'platform')||undefined,
        online:true,
        registrationUrl:formValue(data,'registrationUrl'),
        cover:formValue(data,'cover')||undefined,
        sourceName:formValue(data,'sourceName'),
        sourceUrl:formValue(data,'sourceUrl'),
        beginnerFriendly:data.get('beginnerFriendly')==='on'?true:undefined,
        certificateAvailable:data.get('certificateAvailable')==='on'?true:undefined,
        studentEligible:data.get('studentEligible')==='on'?true:undefined,
        professionalEligible:data.get('professionalEligible')==='on'?true:undefined,
      })})
      form.reset()
      setMessage('Event submitted for review. It will not appear in public discovery unless an admin confirms its details and verifies its price.')
    } catch(requestError) {
      setError(requestError instanceof Error?requestError.message:'Unable to submit this event.')
    } finally {setBusy(false)}
  }

  return <main className="account-page submission-page">
    <SiteHeader/>
    <section className="submission-shell">
      <header className="submission-heading">
        <div className="submission-icon"><CalendarDays size={21}/></div>
        <p className="admin-eyebrow">COMMUNITY SUBMISSION</p>
        <h1>Share an online workshop</h1>
        <p>Help people discover useful learning opportunities. We review every submission and keep its pricing status clear.</p>
      </header>
      <div className="submission-trust"><ShieldCheck size={17}/><span><strong>Nothing is published automatically.</strong> Submissions remain private until reviewed; unclear prices are never marked free.</span></div>
      {error&&<div className="form-message form-error" role="alert">{error}</div>}
      {message&&<div className="form-message form-success" role="status"><CheckCircle2 size={16}/>{message}</div>}
      <form className="submission-form" onSubmit={submit}>
        <section className="submission-section">
          <div className="submission-section-title"><span>01</span><div><h2>Event details</h2><p>Tell us what attendees can expect.</p></div></div>
          <label>Event title<input name="title" minLength={3} maxLength={240} placeholder="e.g. Global AI Safety Workshop" required/></label>
          <div className="submission-two-fields">
            <label>Organizer<input name="organizer" minLength={2} maxLength={200} required/></label>
            <label>Category<input name="category" list="event-category-list" maxLength={100} placeholder="Artificial Intelligence" required/>
              <datalist id="event-category-list">{['Artificial Intelligence','Machine Learning','Cybersecurity','Web Development','Data Science','Cloud Computing','DevOps','Entrepreneurship','Education','Hackathons','Technical Workshops','Webinars','Conferences','Career Development'].map(category=><option key={category} value={category}/>)}</datalist>
            </label>
          </div>
          <label>Short description<textarea name="description" rows={4} maxLength={20000} placeholder="Topics, audience, and what participants will learn."/></label>
        </section>

        <section className="submission-section">
          <div className="submission-section-title"><span>02</span><div><h2>Time and audience</h2><p>Share the organizer’s time zone and eligibility accurately.</p></div></div>
          <div className="submission-two-fields">
            <label>Starts (organizer time)<input name="startAt" type="datetime-local" required/></label>
            <label>IANA time zone<input name="timeZone" defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone} maxLength={100} required/></label>
          </div>
          <div className="submission-two-fields">
            <label>Organizer country<input name="organizerCountry" maxLength={100} required/></label>
            <label>Continent<input name="continent" list="continent-list" maxLength={50} placeholder="North America" required/>
              <datalist id="continent-list">{['Africa','Asia','Europe','North America','South America','Oceania','Antarctica'].map(continent=><option key={continent} value={continent}/>)}</datalist>
            </label>
          </div>
          <div className="submission-two-fields">
            <label>Region (optional)<input name="organizerRegion" maxLength={100}/></label>
            <label>Registration deadline (organizer time, optional)<input name="deadline" type="datetime-local"/></label>
          </div>
          <label>Eligible participant countries (optional)<input name="participantCountries" placeholder="Leave blank if unknown; separate countries with commas"/></label>
          <label>Eligibility scope<select name="participantScope" defaultValue="unspecified"><option value="unspecified">Not stated</option><option value="global">Open worldwide</option><option value="international">International; terms apply</option><option value="country">Country limited</option></select></label>
          <div className="submission-checks">
            <label><input type="checkbox" name="beginnerFriendly"/>Beginner friendly</label>
            <label><input type="checkbox" name="certificateAvailable"/>Certificate available</label>
            <label><input type="checkbox" name="studentEligible"/>Students eligible</label>
            <label><input type="checkbox" name="professionalEligible"/>Professionals eligible</label>
          </div>
        </section>

        <section className="submission-section">
          <div className="submission-section-title"><span>03</span><div><h2>Official links</h2><p>Use the organizer’s listing and registration pages.</p></div></div>
          <label>Source / organizer name<input name="sourceName" minLength={2} maxLength={200} required/></label>
          <label>Official event page<input name="sourceUrl" type="url" pattern="https://.*" placeholder="https://…" required/></label>
          <label>Registration URL<input name="registrationUrl" type="url" pattern="https://.*" placeholder="https://…" required/></label>
          <label>Image URL (optional)<input name="cover" type="url" pattern="https://.*" placeholder="https://…"/></label>
          <label>Platform (optional)<input name="platform" maxLength={100} placeholder="Zoom, YouTube Live, etc."/></label>
        </section>
        <button className="auth-submit submission-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={16}/>:<CalendarDays size={16}/>} {busy?'Submitting…':'Submit for review'}{!busy&&<ArrowRight size={15}/>}</button>
      </form>
      <Link className="inline-back" to="/"><ArrowLeft size={14}/>Back to discovery</Link>
    </section>
    <SiteFooter/>
  </main>
}
