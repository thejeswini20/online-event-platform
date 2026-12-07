import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, CalendarDays, CheckCircle2, ImagePlus, LoaderCircle, Pencil, Plus, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { apiRequest } from './auth'
import { apiFetch } from './api'
import { readApiResponse } from './api-response'
import { isoToLocalDateTime, localDateTimeToIso } from './date-time'
import { SiteFooter, SiteHeader } from './Layout'

type Workshop={
  _id:string;title:string;description?:string;organizer:string;organizerCountry:string;organizerRegion?:string
  continent:string;category:string;startAt:string;endAt?:string;deadline?:string;timeZone:string
  platform?:string;registrationUrl:string;sourceName:string;sourceUrl:string;cover?:string
  priceStatus:'verified_free'|'unverified'|'paid';status:string;difficulty?:string;durationMinutes?:number
  whatYouLearn?:string[];prerequisites?:string[];recordingAvailable?:boolean;certificateAvailable?:boolean
}

type FormState={
  title:string;description:string;organizer:string;organizerCountry:string;organizerRegion:string;continent:string
  category:string;startAt:string;endAt:string;deadline:string;timeZone:string;platform:string;registrationUrl:string
  sourceName:string;sourceUrl:string;cover:string;priceStatus:'unverified'|'paid';difficulty:string
  durationMinutes:string;whatYouLearn:string;prerequisites:string;recordingAvailable:boolean;certificateAvailable:boolean
}

const blankForm=():FormState=>({
  title:'',description:'',organizer:'',organizerCountry:'',organizerRegion:'',continent:'',category:'',
  startAt:'',endAt:'',deadline:'',timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,platform:'',
  registrationUrl:'',sourceName:'',sourceUrl:'',cover:'',priceStatus:'unverified',difficulty:'Beginner',
  durationMinutes:'',whatYouLearn:'',prerequisites:'',recordingAvailable:false,certificateAvailable:false,
})

export function OrganizerDashboardScreen() {
  const [workshops,setWorkshops]=useState<Workshop[]>([])
  const [categories,setCategories]=useState<Array<{name:string}>>([])
  const [form,setForm]=useState<FormState>(blankForm)
  const [editingId,setEditingId]=useState('')
  const [imageFile,setImageFile]=useState<File|null>(null)
  const [loading,setLoading]=useState(true)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [workshopData,categoryData]=await Promise.all([
        apiRequest('/api/organizer/workshops'),
        apiRequest('/api/categories'),
      ])
      setWorkshops(workshopData.events)
      setCategories(categoryData.categories)
    } catch(requestError) {
      setError(requestError instanceof Error?requestError.message:'Unable to load organiser dashboard.')
    } finally {setLoading(false)}
  }

  useEffect(()=>{void load()},[])

  function update<K extends keyof FormState>(key:K,value:FormState[K]) {
    setForm(current=>({...current,[key]:value}))
  }

  function editWorkshop(workshop:Workshop) {
    setEditingId(workshop._id)
    setImageFile(null)
    setForm({
      title:workshop.title,description:workshop.description||'',organizer:workshop.organizer,
      organizerCountry:workshop.organizerCountry,organizerRegion:workshop.organizerRegion||'',
      continent:workshop.continent,category:workshop.category,
      startAt:isoToLocalDateTime(workshop.startAt,workshop.timeZone),
      endAt:workshop.endAt?isoToLocalDateTime(workshop.endAt,workshop.timeZone):'',
      deadline:workshop.deadline?isoToLocalDateTime(workshop.deadline,workshop.timeZone):'',
      timeZone:workshop.timeZone,platform:workshop.platform||'',registrationUrl:workshop.registrationUrl,
      sourceName:workshop.sourceName,sourceUrl:workshop.sourceUrl,cover:workshop.cover||'',
      priceStatus:workshop.priceStatus==='paid'?'paid':'unverified',difficulty:workshop.difficulty||'Beginner',
      durationMinutes:workshop.durationMinutes?String(workshop.durationMinutes):'',
      whatYouLearn:(workshop.whatYouLearn||[]).join('\n'),prerequisites:(workshop.prerequisites||[]).join('\n'),
      recordingAvailable:Boolean(workshop.recordingAvailable),certificateAvailable:Boolean(workshop.certificateAvailable),
    })
    setMessage('')
    setError('')
    window.scrollTo({top:0,behavior:'smooth'})
  }

  function clearForm() {
    setForm(blankForm())
    setEditingId('')
    setImageFile(null)
  }

  async function uploadBanner() {
    if (!imageFile) return form.cover||undefined
    const data=new FormData()
    data.append('image',imageFile)
    const response=await apiFetch('/api/organizer/event-images',{method:'POST',body:data})
    const body=await readApiResponse<{url:string;error?:string}>(response)
    if (!response.ok) throw new Error(body.error||'Banner upload failed.')
    return body.url
  }

  async function saveWorkshop(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    let uploadedBanner=''
    try {
      const cover=await uploadBanner()
      if (imageFile&&cover) uploadedBanner=cover
      const payload={
        title:form.title.trim(),description:form.description.trim()||undefined,
        organizer:form.organizer.trim(),organizerCountry:form.organizerCountry.trim(),
        organizerRegion:form.organizerRegion.trim()||undefined,continent:form.continent.trim(),
        category:form.category,startAt:localDateTimeToIso(form.startAt,form.timeZone),
        endAt:form.endAt?localDateTimeToIso(form.endAt,form.timeZone):undefined,
        deadline:form.deadline?localDateTimeToIso(form.deadline,form.timeZone):undefined,
        timeZone:form.timeZone,platform:form.platform.trim()||undefined,
        ...(editingId?{}:{online:true}),
        registrationUrl:form.registrationUrl,sourceName:form.sourceName.trim(),sourceUrl:form.sourceUrl,
        cover,priceStatus:form.priceStatus,difficulty:form.difficulty,
        durationMinutes:form.durationMinutes?Number(form.durationMinutes):undefined,
        whatYouLearn:form.whatYouLearn.split('\n').map(item=>item.trim()).filter(Boolean),
        prerequisites:form.prerequisites.split('\n').map(item=>item.trim()).filter(Boolean),
        recordingAvailable:form.recordingAvailable,certificateAvailable:form.certificateAvailable,
      }
      if (editingId) {
        await apiRequest(`/api/organizer/workshops/${editingId}`,{method:'PUT',body:JSON.stringify(payload)})
        setMessage('Workshop updated and returned to the review queue.')
      } else {
        await apiRequest('/api/events',{method:'POST',body:JSON.stringify(payload)})
        setMessage('Workshop submitted. It will appear publicly only after admin review.')
      }
      clearForm()
      await load()
    } catch(requestError) {
      const imageId=uploadedBanner.match(/^\/api\/event-images\/([a-f\d]{24})$/i)?.[1]
      if (imageId) {
        try { await apiRequest(`/api/organizer/event-images/${imageId}`,{method:'DELETE'}) }
        catch(cleanupError) { console.error('Unable to remove the unused organiser banner.',cleanupError) }
      }
      setError(requestError instanceof Error?requestError.message:'Could not save this workshop.')
    } finally {setBusy(false)}
  }

  return <main className="account-page organizer-page">
    <SiteHeader/>
    <section className="organizer-shell">
      <header className="organizer-heading">
        <div><p className="admin-eyebrow">ORGANISER WORKSPACE</p><h1>Your workshops</h1><p>Submit online workshops, manage drafts in review, and track approval status.</p></div>
        <button className="organizer-refresh" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/>Refresh</button>
      </header>
      <div className="organizer-stats">
        <div><span>Total submissions</span><strong>{workshops.length}</strong></div>
        <div><span>Awaiting review</span><strong>{workshops.filter(item=>item.status==='pending').length}</strong></div>
        <div><span>Published</span><strong>{workshops.filter(item=>item.status==='approved').length}</strong></div>
      </div>
      {error&&<div className="form-message form-error" role="alert">{error}</div>}
      {message&&<div className="form-message form-success" role="status"><CheckCircle2 size={16}/>{message}</div>}

      <section className="organizer-form-card">
        <div className="organizer-form-heading"><div><p className="admin-eyebrow">{editingId?'EDIT SUBMISSION':'NEW SUBMISSION'}</p><h2>{editingId?'Update workshop details':'Submit an online workshop'}</h2><p>Every submission is reviewed before publishing. Only virtual events are accepted.</p></div>{editingId&&<button type="button" className="text-button" onClick={clearForm}>Cancel edit</button>}</div>
        <form className="organizer-form" onSubmit={saveWorkshop}>
          <label>Workshop title<input value={form.title} onChange={event=>update('title',event.target.value)} minLength={3} maxLength={240} required/></label>
          <label>Description<textarea value={form.description} onChange={event=>update('description',event.target.value)} rows={4} maxLength={20000} required/></label>
          <div className="submission-two-fields">
            <label>Organiser / organisation<input value={form.organizer} onChange={event=>update('organizer',event.target.value)} minLength={2} maxLength={200} required/></label>
            <label>Category<select value={form.category} onChange={event=>update('category',event.target.value)} required><option value="">Select category</option>{categories.map(item=><option key={item.name}>{item.name}</option>)}</select></label>
          </div>
          <div className="submission-two-fields">
            <label>Start date and time<input type="datetime-local" value={form.startAt} onChange={event=>update('startAt',event.target.value)} required/></label>
            <label>Time zone (IANA)<input value={form.timeZone} onChange={event=>update('timeZone',event.target.value)} placeholder="Asia/Kolkata" required/></label>
          </div>
          <div className="submission-two-fields">
            <label>Duration (minutes)<input type="number" min={1} max={1440} value={form.durationMinutes} onChange={event=>update('durationMinutes',event.target.value)}/></label>
            <label>Difficulty<select value={form.difficulty} onChange={event=>update('difficulty',event.target.value)}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
          </div>
          <div className="submission-two-fields">
            <label>Country<input value={form.organizerCountry} onChange={event=>update('organizerCountry',event.target.value)} maxLength={100} required/></label>
            <label>Continent<input value={form.continent} onChange={event=>update('continent',event.target.value)} maxLength={50} placeholder="Asia" required/></label>
          </div>
          <div className="submission-two-fields">
            <label>Registration deadline<input type="datetime-local" value={form.deadline} onChange={event=>update('deadline',event.target.value)}/></label>
            <label>Price status<select value={form.priceStatus} onChange={event=>update('priceStatus',event.target.value as FormState['priceStatus'])}><option value="unverified">Not yet verified</option><option value="paid">Paid</option></select></label>
          </div>
          <label>Registration URL<input type="url" value={form.registrationUrl} onChange={event=>update('registrationUrl',event.target.value)} placeholder="https://…" required/></label>
          <div className="submission-two-fields">
            <label>Official workshop page<input type="url" value={form.sourceUrl} onChange={event=>update('sourceUrl',event.target.value)} placeholder="https://…" required/></label>
            <label>Source / organiser name<input value={form.sourceName} onChange={event=>update('sourceName',event.target.value)} minLength={2} maxLength={200} required/></label>
          </div>
          <div className="submission-two-fields">
            <label>Banner image URL<input type="url" value={form.cover.startsWith('/api/event-images/')?'':form.cover} onChange={event=>{setImageFile(null);update('cover',event.target.value)}} placeholder="https://…"/></label>
            <label className="banner-upload"><ImagePlus size={16}/>Upload banner<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={event=>{setImageFile(event.target.files?.[0]||null);if(event.target.files?.[0])update('cover','')}}/>{imageFile&&<small>{imageFile.name}</small>}</label>
          </div>
          <label>What attendees will learn<textarea value={form.whatYouLearn} onChange={event=>update('whatYouLearn',event.target.value)} rows={3} placeholder="One learning outcome per line"/></label>
          <label>Prerequisites<textarea value={form.prerequisites} onChange={event=>update('prerequisites',event.target.value)} rows={2} placeholder="One prerequisite per line"/></label>
          <div className="submission-checks"><label><input type="checkbox" checked={form.recordingAvailable} onChange={event=>update('recordingAvailable',event.target.checked)}/>Recording available</label><label><input type="checkbox" checked={form.certificateAvailable} onChange={event=>update('certificateAvailable',event.target.checked)}/>Certificate available</label></div>
          <button className="auth-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={16}/>:editingId?<Pencil size={15}/>:<Plus size={16}/>} {busy?'Saving…':editingId?'Update submission':'Submit for admin review'}{!busy&&<ArrowRight size={15}/>}</button>
        </form>
      </section>

      <section className="organizer-list-section">
        <div className="section-head"><div><h2 className="section-title">Submission history</h2><p className="section-sub">Drafts and unapproved listings are visible only to you and administrators.</p></div></div>
        {loading?<div className="route-loading"><LoaderCircle className="spin"/>Loading submissions…</div>:workshops.length===0?<div className="empty-state"><CalendarDays size={22}/><h3>No workshops submitted yet</h3><p>Your submissions and review updates will appear here.</p></div>:
          <div className="organizer-workshop-list">{workshops.map(workshop=><article key={workshop._id} className="organizer-workshop-row">
            <div className="organizer-workshop-info"><span className={`workshop-status status-${workshop.status}`}>{workshop.status.replaceAll('_',' ')}</span><h3>{workshop.title}</h3><p>{workshop.category} · {new Date(workshop.startAt).toLocaleString()} · {workshop.priceStatus.replaceAll('_',' ')}</p></div>
            <div className="organizer-row-actions">{workshop.status==='approved'&&<Link to={`/events/${workshop._id}`}>View listing</Link>}{['pending','rejected'].includes(workshop.status)&&<button type="button" onClick={()=>editWorkshop(workshop)}><Pencil size={14}/>Edit</button>}</div>
          </article>)}</div>}
      </section>
    </section>
    <SiteFooter/>
  </main>
}
