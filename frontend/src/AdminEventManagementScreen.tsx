import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, BarChart3, CalendarClock, CheckCircle2, Clock3, Eye, ExternalLink, LoaderCircle, Pencil, Plus, RefreshCw, Search, Trash2, Users, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { apiRequest } from './auth'
import { apiFetch } from './api'
import { readApiResponse } from './api-response'
import { isoToLocalDateTime, localDateTimeToIso } from './date-time'
import { EventCover } from './EventCover'
import { AdminSubnav, SiteFooter, SiteHeader } from './Layout'

type EventState='draft'|'published'|'scheduled'
type PriceState='verified_free'|'unverified'|'paid'
type Speaker={name:string;role:string;bio:string}
type AgendaItem={time:string;title:string;description:string}
type EventForm={
  title:string;description:string;organizer:string;organizerCountry:string;organizerRegion:string;continent:string
  participantCountries:string;participantScope:string;category:string;startAt:string;endAt:string;deadline:string
  timeZone:string;platform:string;registrationUrl:string;cover:string;sourceName:string;sourceUrl:string
  priceStatus:PriceState;priceEvidence:string;state:EventState;publishAt:string
  beginnerFriendly:boolean;certificateAvailable:boolean;studentEligible:boolean;professionalEligible:boolean
  difficulty:string;durationMinutes:string;whatYouLearn:string;prerequisites:string;recordingAvailable:boolean
  featured:boolean;trending:boolean;editorsPick:boolean;sponsored:boolean
  speakers:Speaker[];agenda:AgendaItem[]
}
type ManagedEvent=Omit<EventForm,'state'|'startAt'|'endAt'|'deadline'|'publishAt'|'participantCountries'|'durationMinutes'|'whatYouLearn'|'prerequisites'>&{
  _id:string;state:string;status:string;startAt:string;endAt?:string;deadline?:string;publishAt?:string
  participantCountries:string[]
  durationMinutes?:number;whatYouLearn?:string[];prerequisites?:string[]
  createdAt:string;updatedAt:string;analytics:{views:number;registrations:number;saves:number}
}
type EventAnalytics={
  statusCounts:Record<string,number>;categories:{name:string;count:number}[];views:number;registrations:number;saves:number;total:number
}
type ListResponse={events:ManagedEvent[];total:number;page:number;limit:number;hasMore:boolean;analytics:EventAnalytics}
type AdminStats={events:number;activeWorkshops:number;users:number;learners:number;organizers:number;pendingWorkshops:number;approvedWorkshops:number;rejectedWorkshops:number;draftWorkshops:number;expired:number}
type DuplicateEvent={_id:string;title:string;organizer:string;startAt:string;status:string;sourceUrl:string}
type DuplicateGroup={_id:{title:string;organizer:string;startAt:string};count:number;events:DuplicateEvent[]}

function blankForm():EventForm {
  return {
    title:'',description:'',organizer:'',organizerCountry:'',organizerRegion:'',continent:'',
    participantCountries:'',participantScope:'unspecified',category:'',startAt:'',endAt:'',deadline:'',
    timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,platform:'',registrationUrl:'',cover:'',
    sourceName:'',sourceUrl:'',priceStatus:'unverified',priceEvidence:'',state:'draft',publishAt:'',
    beginnerFriendly:false,certificateAvailable:false,studentEligible:false,professionalEligible:false,
    difficulty:'Beginner',durationMinutes:'',whatYouLearn:'',prerequisites:'',recordingAvailable:false,
    featured:false,trending:false,editorsPick:false,sponsored:false,
    speakers:[],agenda:[],
  }
}

function formatEventDate(value:string,timeZone:string) {
  return new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone}).format(new Date(value))
}

export function AdminEventManagementScreen() {
  const [events,setEvents]=useState<ManagedEvent[]>([])
  const [adminStats,setAdminStats]=useState<AdminStats>({events:0,activeWorkshops:0,users:0,learners:0,organizers:0,pendingWorkshops:0,approvedWorkshops:0,rejectedWorkshops:0,draftWorkshops:0,expired:0})
  const [duplicateGroups,setDuplicateGroups]=useState<DuplicateGroup[]>([])
  const [analytics,setAnalytics]=useState<EventAnalytics>({statusCounts:{},categories:[],views:0,registrations:0,saves:0,total:0})
  const [total,setTotal]=useState(0)
  const [hasMore,setHasMore]=useState(false)
  const [page,setPage]=useState(1)
  const [search,setSearch]=useState('')
  const [statusFilter,setStatusFilter]=useState('all')
  const [priceFilter,setPriceFilter]=useState('all')
  const [form,setForm]=useState<EventForm>(blankForm)
  const [editingId,setEditingId]=useState('')
  const [imageFile,setImageFile]=useState<File|null>(null)
  const [editorOpen,setEditorOpen]=useState(false)
  const [loading,setLoading]=useState(true)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const editorRef=useRef<HTMLElement>(null)
  const imagePreview=useMemo(()=>imageFile?URL.createObjectURL(imageFile):'', [imageFile])

  useEffect(()=>()=>{if(imagePreview)URL.revokeObjectURL(imagePreview)},[imagePreview])
  useEffect(()=>{
    if (editorOpen) editorRef.current?.scrollIntoView({behavior:'smooth',block:'start'})
  },[editorOpen])

  async function loadEvents() {
    setLoading(true)
    setError('')
    try {
      const params=new URLSearchParams({page:String(page),limit:'12',status:statusFilter,priceStatus:priceFilter})
      if (search.trim()) params.set('search',search.trim())
      const [result,stats,duplicateResult]=await Promise.all([
        apiRequest(`/api/admin/events?${params}`) as Promise<ListResponse>,
        apiRequest('/api/admin/stats') as Promise<AdminStats>,
        apiRequest('/api/admin/events/duplicates') as Promise<{groups:DuplicateGroup[]}>,
      ])
      setEvents(result.events)
      setTotal(result.total)
      setHasMore(result.hasMore)
      setAnalytics(result.analytics)
      setAdminStats(stats)
      setDuplicateGroups(duplicateResult.groups)
    } catch(requestError) {
      setError(requestError instanceof Error?requestError.message:'Unable to load event management data.')
    } finally {setLoading(false)}
  }

  useEffect(()=>{
    const timer=setTimeout(()=>void loadEvents(),250)
    const refresh=window.setInterval(()=>{
      if (document.visibilityState==='visible') void loadEvents()
    },30_000)
    return ()=>{clearTimeout(timer);window.clearInterval(refresh)}
  },[page,search,statusFilter,priceFilter])

  function update<K extends keyof EventForm>(key:K,value:EventForm[K]) {
    setForm(current=>({...current,[key]:value}))
  }

  function resetEditor() {
    setForm(blankForm())
    setEditingId('')
    setImageFile(null)
    setEditorOpen(false)
  }

  function editEvent(event:ManagedEvent) {
    const editableState:EventState=event.state==='published'||event.state==='scheduled'?event.state:'draft'
    setEditingId(event._id)
    setImageFile(null)
    setForm({
      title:event.title,description:event.description||'',organizer:event.organizer,
      organizerCountry:event.organizerCountry,organizerRegion:event.organizerRegion||'',continent:event.continent,
      participantCountries:(event.participantCountries||[]).join(', '),participantScope:event.participantScope||'unspecified',
      category:event.category,startAt:isoToLocalDateTime(event.startAt,event.timeZone),
      endAt:event.endAt?isoToLocalDateTime(event.endAt,event.timeZone):'',
      deadline:event.deadline?isoToLocalDateTime(event.deadline,event.timeZone):'',
      timeZone:event.timeZone,platform:event.platform||'',registrationUrl:event.registrationUrl,cover:event.cover||'',
      sourceName:event.sourceName||'',sourceUrl:event.sourceUrl||'',priceStatus:event.priceStatus,priceEvidence:event.priceEvidence||'',
      state:editableState,publishAt:event.publishAt?isoToLocalDateTime(event.publishAt,Intl.DateTimeFormat().resolvedOptions().timeZone):'',
      beginnerFriendly:Boolean(event.beginnerFriendly),certificateAvailable:Boolean(event.certificateAvailable),
      studentEligible:Boolean(event.studentEligible),professionalEligible:Boolean(event.professionalEligible),
      difficulty:event.difficulty||'Beginner',durationMinutes:event.durationMinutes?String(event.durationMinutes):'',
      whatYouLearn:(event.whatYouLearn||[]).join('\n'),prerequisites:(event.prerequisites||[]).join('\n'),
      recordingAvailable:Boolean(event.recordingAvailable),featured:Boolean(event.featured),
      trending:Boolean(event.trending),editorsPick:Boolean(event.editorsPick),sponsored:Boolean(event.sponsored),
      speakers:event.speakers||[],agenda:event.agenda||[],
    })
    setEditorOpen(true)
    setMessage('')
  }

  async function uploadImage(file:File) {
    const data=new FormData()
    data.append('image',file)
    const response=await apiFetch('/api/admin/event-images',{method:'POST',body:data})
    const body=await readApiResponse<{url:string;error?:string}>(response)
    if (!response.ok) throw new Error(body.error||'Image upload failed.')
    return body.url
  }

  async function deleteUnusedImage(url:string) {
    const match=url.match(/^\/api\/event-images\/([a-f\d]{24})$/i)
    if (!match) return
    try {
      const response=await apiFetch(`/api/admin/event-images/${match[1]}`,{method:'DELETE'})
      if (!response.ok&&response.status!==404) console.warn('An unused event image could not be removed.')
    } catch { console.warn('An unused event image could not be removed.') }
  }

  async function saveEvent(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    let uploadedCover=''
    try {
      const cover=imageFile?await uploadImage(imageFile):form.cover.trim()
      if (imageFile) uploadedCover=cover
      const body={
        ...form,
        startAt:localDateTimeToIso(form.startAt,form.timeZone),
        endAt:form.endAt?localDateTimeToIso(form.endAt,form.timeZone):undefined,
        deadline:form.deadline?localDateTimeToIso(form.deadline,form.timeZone):undefined,
        publishAt:form.state==='scheduled'&&form.publishAt
          ?localDateTimeToIso(form.publishAt,Intl.DateTimeFormat().resolvedOptions().timeZone):undefined,
        participantCountries:form.participantCountries.split(',').map(country=>country.trim()).filter(Boolean),
        cover:cover||undefined,
        sourceName:form.sourceName.trim()||form.organizer,
        sourceUrl:form.sourceUrl.trim()||form.registrationUrl,
        speakers:form.speakers.filter(speaker=>speaker.name.trim()).map(speaker=>({
          name:speaker.name.trim(),role:speaker.role.trim()||undefined,bio:speaker.bio.trim()||undefined,
        })),
        agenda:form.agenda.filter(item=>item.title.trim()).map(item=>({
          time:item.time.trim()||undefined,title:item.title.trim(),description:item.description.trim()||undefined,
        })),
        durationMinutes:form.durationMinutes?Number(form.durationMinutes):undefined,
        whatYouLearn:form.whatYouLearn.split('\n').map(item=>item.trim()).filter(Boolean),
        prerequisites:form.prerequisites.split('\n').map(item=>item.trim()).filter(Boolean),
      }
      await apiRequest(editingId?`/api/admin/events/${editingId}`:'/api/admin/events',{
        method:editingId?'PUT':'POST',body:JSON.stringify(body),
      })
      if (editingId&&form.cover&&form.cover!==cover) await deleteUnusedImage(form.cover)
      setMessage(form.state==='published'?'Workshop published and visible in public discovery.':form.state==='scheduled'?'Workshop scheduled for publication.':'Workshop saved as a draft.')
      setPage(1)
      setSearch('')
      setStatusFilter(form.state==='published'?'published':form.state)
      setPriceFilter('all')
      setForm(blankForm())
      setEditingId('')
      setImageFile(null)
      setEditorOpen(false)
      await loadEvents()
    } catch(requestError) {
      if (uploadedCover) await deleteUnusedImage(uploadedCover)
      setError(requestError instanceof Error?requestError.message:'Unable to save this event.')
    } finally {setBusy(false)}
  }

  async function updateState(event:ManagedEvent,state:EventState) {
    if (state==='draft'&&!window.confirm(`Unpublish "${event.title}" and keep it as a draft?`)) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest(`/api/admin/events/${event._id}/state`,{
        method:'PATCH',
        body:JSON.stringify({
          state,
          publishAt:state==='scheduled'?event.publishAt:undefined,
        }),
      })
      setMessage(state==='published'?'Event published.':state==='draft'?'Event unpublished and saved as a draft.':'Event scheduled.')
      await loadEvents()
    } catch(requestError) {setError(requestError instanceof Error?requestError.message:'Could not update event status.')}
    finally {setBusy(false)}
  }

  async function deleteEvent(event:Pick<ManagedEvent,'_id'|'title'>) {
    if (!window.confirm(`Permanently delete "${event.title}"? Registrations and saved references will also be removed.`)) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest(`/api/admin/events/${event._id}`,{method:'DELETE'})
      setMessage('Event deleted.')
      await loadEvents()
    } catch(requestError) {setError(requestError instanceof Error?requestError.message:'Could not delete event.')}
    finally {setBusy(false)}
  }

  function setSpeaker(index:number,key:keyof Speaker,value:string) {
    setForm(current=>({...current,speakers:current.speakers.map((speaker,i)=>i===index?{...speaker,[key]:value}:speaker)}))
  }

  function setAgenda(index:number,key:keyof AgendaItem,value:string) {
    setForm(current=>({...current,agenda:current.agenda.map((item,i)=>i===index?{...item,[key]:value}:item)}))
  }

  const statusCounts=analytics.statusCounts
  const publishedCount=statusCounts.approved||0
  const draftCount=statusCounts.draft||0
  const scheduledCount=statusCounts.scheduled||0
  const maxCategory=Math.max(...analytics.categories.map(item=>item.count),1)

  return <main className="account-page admin-page event-management-page">
    <SiteHeader/>
    <section className="admin-content event-management-content">
      <AdminSubnav/>
      <header className="event-management-heading">
        <div><p className="admin-eyebrow">ADMIN CONTROL ROOM</p><h1>Workshop management</h1><p>Review, create, schedule, and measure online workshops. Data refreshes every 30 seconds.</p></div>
        <div className="event-management-heading-actions"><button className="reload-btn" onClick={()=>void loadEvents()} disabled={loading}><RefreshCw size={15}/>Refresh</button><button type="button" className="auth-submit" onClick={()=>{resetEditor();setEditorOpen(true)}}><Plus size={15}/>Create event</button></div>
      </header>
      {(error||message)&&<div className={`form-message ${error?'form-error':'form-success'}`} role={error?'alert':'status'}>{error||message}</div>}

      <section className="event-management-metrics">
        <article><span>Total workshops</span><strong>{adminStats.events}</strong><small>All review and publish states</small></article>
        <article><span>Active events</span><strong>{adminStats.activeWorkshops}</strong><small>Upcoming and publicly listed</small></article>
        <article><span>Published</span><strong>{publishedCount}</strong><small>Approved and live</small></article>
        <article><span>Drafts</span><strong>{draftCount}</strong><small>Not visible publicly</small></article>
        <article><span>Scheduled</span><strong>{scheduledCount}</strong><small>Awaiting publish time</small></article>
        <article><span>Pending review</span><strong>{adminStats.pendingWorkshops}</strong><small>Organiser submissions</small></article>
        <article><span>Rejected</span><strong>{adminStats.rejectedWorkshops}</strong><small>Not visible publicly</small></article>
        <article><span>Expired</span><strong>{adminStats.expired}</strong><small>Past events removed from discovery</small></article>
        <article><span>Expired</span><strong>{adminStats.expired}</strong><small>Past events removed from discovery</small></article>
        <article><span>Users</span><strong>{adminStats.users}</strong><small>{adminStats.learners} learners · {adminStats.organizers} organisers</small></article>
        <article><span>Total views</span><strong>{analytics.views.toLocaleString()}</strong><small>Event detail visits</small></article>
        <article><span>Registrations</span><strong>{analytics.registrations.toLocaleString()}</strong><small>Tracked confirmations</small></article>
      </section>

      <section className="event-analytics-panel">
        <div className="event-analytics-title"><div><BarChart3 size={17}/><div><h2>Workshop analytics</h2><p>Live totals across saved workshops</p></div></div><div><Users size={15}/>{analytics.saves.toLocaleString()} saved</div></div>
        {analytics.categories.length?<div className="event-category-chart">{analytics.categories.map(item=><div className="event-category-bar" key={item.name}><span>{item.name}</span><div><i style={{width:`${Math.max(4,item.count/maxCategory*100)}%`}}/></div><strong>{item.count}</strong></div>)}</div>:<p className="admin-event-empty">Category metrics will appear when events are created.</p>}
      </section>

      <section className="managed-events-panel duplicate-review-panel">
        <header className="managed-events-heading"><div><h2>Potential duplicates <span>{duplicateGroups.reduce((total,group)=>total+group.count-1,0)}</span></h2><p>Matched by normalized title, organizer, and exact start time. Review each group before removing records.</p></div></header>
        {!duplicateGroups.length?<p className="admin-event-empty">No duplicate events found.</p>:
          <div className="duplicate-review-list">{duplicateGroups.map(group=><article className="duplicate-review-group" key={`${group._id.title}-${group._id.organizer}-${group._id.startAt}`}>
            <header><strong>{group.events[0]?.title}</strong><span>{group.events[0]?.organizer} · {formatEventDate(group._id.startAt,Intl.DateTimeFormat().resolvedOptions().timeZone)}</span></header>
            {group.events.map(event=><div className="duplicate-review-event" key={event._id}>
              <span>{event.status}</span><a href={event.sourceUrl} target="_blank" rel="noopener noreferrer">Open source</a>
              <button className="delete-event-action" disabled={busy} onClick={()=>void deleteEvent(event)}><Trash2 size={14}/>Remove record</button>
            </div>)}
          </article>)}</div>}
      </section>

      {editorOpen&&<section className="event-editor-panel" ref={editorRef}>
        <header className="event-editor-heading"><div><p className="admin-eyebrow">{editingId?'EDIT WORKSHOP':'NEW WORKSHOP'}</p><h2>{editingId?'Update workshop details':'Create an online workshop'}</h2><p>Drafts stay private. Only approved online workshops appear in public discovery.</p></div><button className="icon-btn" type="button" aria-label="Close editor" onClick={resetEditor}><X size={18}/></button></header>
        <form className="event-editor-grid" onSubmit={saveEvent}>
          <div className="event-editor-fields">
            <section className="event-form-section"><h3>Workshop details</h3>
              <label>Workshop title<input value={form.title} onChange={event=>update('title',event.target.value)} minLength={3} maxLength={240} required/></label>
              <label>Description<textarea value={form.description} onChange={event=>update('description',event.target.value)} rows={4} maxLength={20000}/></label>
              <div className="two-fields"><label>Category<input value={form.category} onChange={event=>update('category',event.target.value)} maxLength={100} required/></label><label>Organizer<input value={form.organizer} onChange={event=>update('organizer',event.target.value)} maxLength={200} required/></label></div>
              <div className="two-fields"><label>Organizer country<input value={form.organizerCountry} onChange={event=>update('organizerCountry',event.target.value)} maxLength={100} required/></label><label>Continent<input value={form.continent} onChange={event=>update('continent',event.target.value)} maxLength={50} required/></label></div>
              <label>Region (optional)<input value={form.organizerRegion} onChange={event=>update('organizerRegion',event.target.value)} maxLength={100}/></label>
            </section>

            <section className="event-form-section"><h3>Date and registration</h3>
              <div className="two-fields"><label>Event start (organizer time)<input type="datetime-local" value={form.startAt} onChange={event=>update('startAt',event.target.value)} required/></label><label>Time zone<input value={form.timeZone} onChange={event=>update('timeZone',event.target.value)} maxLength={100} required/></label></div>
              <div className="two-fields"><label>Event end (optional)<input type="datetime-local" value={form.endAt} onChange={event=>update('endAt',event.target.value)}/></label><label>Registration deadline (optional)<input type="datetime-local" value={form.deadline} onChange={event=>update('deadline',event.target.value)}/></label></div>
              <label>Official registration URL<input type="url" pattern="https://.*" value={form.registrationUrl} onChange={event=>update('registrationUrl',event.target.value)} required/></label>
              <div className="two-fields"><label>Source name<input value={form.sourceName} onChange={event=>update('sourceName',event.target.value)} placeholder={form.organizer}/></label><label>Original event page<input type="url" pattern="https://.*" value={form.sourceUrl} onChange={event=>update('sourceUrl',event.target.value)} placeholder="Defaults to registration URL"/></label></div>
              <label>Platform (optional)<input value={form.platform} onChange={event=>update('platform',event.target.value)} maxLength={100} placeholder="Zoom, YouTube Live, etc."/></label>
            </section>

            <section className="event-form-section"><h3>Pricing and publishing</h3>
              <div className="two-fields"><label>Pricing status<select value={form.priceStatus} onChange={event=>update('priceStatus',event.target.value as PriceState)}><option value="unverified">Price unverified</option><option value="verified_free">Free — verified</option><option value="paid">Paid</option></select></label><label>Publication<select value={form.state} onChange={event=>update('state',event.target.value as EventState)}><option value="draft">Save as draft</option><option value="published">Publish now</option><option value="scheduled">Schedule publication</option></select></label></div>
              {form.state==='scheduled'&&<label>Publish date/time (your local time)<input type="datetime-local" value={form.publishAt} onChange={event=>update('publishAt',event.target.value)} required/></label>}
              {form.priceStatus==='verified_free'&&<label>Pricing evidence (required)<textarea value={form.priceEvidence} onChange={event=>update('priceEvidence',event.target.value)} rows={3} maxLength={3000} placeholder="Record the official source's explicit zero-cost registration evidence." required/></label>}
              {form.state==='published'&&form.priceStatus==='unverified'&&<p className="admin-event-warning">Pricing is not verified. The listing will be marked clearly so learners can confirm details with the organiser.</p>}
              <label className="event-audience-label">Participant countries (comma separated)<input value={form.participantCountries} onChange={event=>update('participantCountries',event.target.value)} placeholder="Leave blank if unknown"/></label>
              <label>Eligibility scope<select value={form.participantScope} onChange={event=>update('participantScope',event.target.value)}><option value="unspecified">Not stated</option><option value="global">Open worldwide</option><option value="international">International; terms apply</option><option value="country">Country limited</option></select></label>
              <div className="event-checkbox-grid">{([
                ['beginnerFriendly','Beginner friendly'],['certificateAvailable','Certificate available'],
                ['studentEligible','Students eligible'],['professionalEligible','Professionals eligible'],
              ] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={form[key]} onChange={event=>update(key,event.target.checked)}/>{label}</label>)}</div>
            </section>

            <section className="event-form-section"><h3>Learning details and placement</h3>
              <div className="two-fields"><label>Difficulty<select value={form.difficulty} onChange={event=>update('difficulty',event.target.value)}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label><label>Duration (minutes)<input type="number" min={1} max={1440} value={form.durationMinutes} onChange={event=>update('durationMinutes',event.target.value)}/></label></div>
              <label>What attendees will learn<textarea value={form.whatYouLearn} onChange={event=>update('whatYouLearn',event.target.value)} rows={3} placeholder="One learning outcome per line"/></label>
              <label>Prerequisites<textarea value={form.prerequisites} onChange={event=>update('prerequisites',event.target.value)} rows={2} placeholder="One prerequisite per line"/></label>
              <div className="event-checkbox-grid">{([
                ['recordingAvailable','Recording available'],['featured','Feature on homepage'],
                ['trending','Mark as trending'],
                ['editorsPick','Editor’s pick'],['sponsored','Sponsored placement'],
              ] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={form[key]} onChange={event=>update(key,event.target.checked)}/>{label}</label>)}</div>
            </section>

            <section className="event-form-section"><div className="event-section-heading"><h3>Speakers</h3><button type="button" className="reload-btn" onClick={()=>setForm(current=>({...current,speakers:[...current.speakers,{name:'',role:'',bio:''}]}))}><Plus size={13}/>Add speaker</button></div>
              {!form.speakers.length&&<p className="admin-event-empty">No speakers added.</p>}
              {form.speakers.map((speaker,index)=><div className="repeater-card" key={`speaker-${index}`}><button type="button" className="repeater-remove" aria-label="Remove speaker" onClick={()=>setForm(current=>({...current,speakers:current.speakers.filter((_,i)=>i!==index)}))}><X size={14}/></button>
                <div className="two-fields"><label>Name<input value={speaker.name} onChange={event=>setSpeaker(index,'name',event.target.value)} maxLength={150}/></label><label>Role / title<input value={speaker.role} onChange={event=>setSpeaker(index,'role',event.target.value)} maxLength={150}/></label></div>
                <label>Bio<textarea value={speaker.bio} onChange={event=>setSpeaker(index,'bio',event.target.value)} rows={2} maxLength={2000}/></label>
              </div>)}
            </section>

            <section className="event-form-section"><div className="event-section-heading"><h3>Agenda</h3><button type="button" className="reload-btn" onClick={()=>setForm(current=>({...current,agenda:[...current.agenda,{time:'',title:'',description:''}]}))}><Plus size={13}/>Add agenda item</button></div>
              {!form.agenda.length&&<p className="admin-event-empty">No agenda items added.</p>}
              {form.agenda.map((item,index)=><div className="repeater-card" key={`agenda-${index}`}><button type="button" className="repeater-remove" aria-label="Remove agenda item" onClick={()=>setForm(current=>({...current,agenda:current.agenda.filter((_,i)=>i!==index)}))}><X size={14}/></button>
                <div className="two-fields"><label>Time / duration<input value={item.time} onChange={event=>setAgenda(index,'time',event.target.value)} maxLength={80}/></label><label>Session title<input value={item.title} onChange={event=>setAgenda(index,'title',event.target.value)} maxLength={200}/></label></div>
                <label>Session details<textarea value={item.description} onChange={event=>setAgenda(index,'description',event.target.value)} rows={2} maxLength={2000}/></label>
              </div>)}
            </section>

            <section className="event-form-section"><h3>Banner image</h3>
              <label>Upload image (JPEG, PNG, WebP or GIF; max 5 MB)<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={event=>setImageFile(event.target.files?.[0]||null)}/></label>
              <label>Or use an HTTPS image URL<input value={form.cover} onChange={event=>update('cover',event.target.value)} maxLength={1000} placeholder="https://…"/></label>
            </section>
            <div className="event-editor-actions"><button className="auth-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={15}/>:<CheckCircle2 size={15}/>} {busy?'Saving…':editingId?'Save changes':'Save event'}</button><button type="button" className="reload-btn" onClick={resetEditor} disabled={busy}>Cancel</button></div>
          </div>

          <aside className="event-live-preview"><div className="event-live-preview-head"><Eye size={15}/><strong>Live preview</strong><span>Private until published</span></div>
            <div className="event-preview-cover">{imagePreview?<img src={imagePreview} alt="Selected banner preview"/>:<EventCover src={form.cover} title={form.title||'Your event title'} category={form.category||'Category'}/>}</div>
            <div className="event-preview-body"><div className="event-preview-tags"><span>{form.category||'Category'}</span><span className={`event-preview-status price-${form.priceStatus}`}>{form.priceStatus==='verified_free'?'VERIFIED FREE':form.priceStatus==='paid'?'PAID':'PRICE UNVERIFIED'}</span></div>
              <h3>{form.title||'Your event title'}</h3><p>{form.organizer||'Organizer'}{form.organizerCountry?` · ${form.organizerCountry}`:''}</p>
              <div><CalendarClock size={14}/>{form.startAt?`${form.startAt.replace('T',' ')} · ${form.timeZone}`:'Event date and time'}</div>
              <div><Clock3 size={14}/>{form.state==='scheduled'&&form.publishAt?`Publishes ${form.publishAt.replace('T',' ')}`:form.state==='published'?'Ready to publish':'Saved privately as a draft'}</div>
              {!!form.speakers.filter(speaker=>speaker.name.trim()).length&&<small>{form.speakers.filter(speaker=>speaker.name.trim()).length} speaker(s)</small>}
              {!!form.agenda.filter(item=>item.title.trim()).length&&<small>{form.agenda.filter(item=>item.title.trim()).length} agenda item(s)</small>}
            </div>
          </aside>
        </form>
      </section>}

      <section className="managed-events-panel">
        <header className="managed-events-heading"><div><h2>Events <span>{total}</span></h2><p>Manage publishing, schedules, and event details.</p></div></header>
        <div className="managed-event-filters">
          <label className="event-search"><Search size={16}/><input value={search} onChange={event=>{setSearch(event.target.value);setPage(1)}} placeholder="Search title, organizer, category"/></label>
          <select aria-label="Filter by status" value={statusFilter} onChange={event=>{setStatusFilter(event.target.value);setPage(1)}}><option value="all">All statuses</option><option value="published">Published</option><option value="draft">Drafts</option><option value="scheduled">Scheduled</option><option value="pending">Pending review</option><option value="expired">Expired</option><option value="rejected">Rejected</option></select>
          <select aria-label="Filter by price" value={priceFilter} onChange={event=>{setPriceFilter(event.target.value);setPage(1)}}><option value="all">All pricing</option><option value="verified_free">Verified free</option><option value="unverified">Price unverified</option><option value="paid">Paid</option></select>
        </div>
        {loading?<div className="admin-event-empty">Loading events…</div>:!events.length?<div className="admin-event-empty"><CalendarClock size={23}/><strong>No matching events</strong><span>Create an event or adjust the search and filters.</span></div>:
          <div className="managed-event-list">{events.map(event=><article className="managed-event-row" key={event._id}>
            <div className="managed-event-cover"><EventCover src={event.cover} title={event.title} category={event.category}/></div>
            <div className="managed-event-main">            <div className="managed-event-title-row"><h3>{event.title}</h3><span className={`managed-event-state state-${event.state}`}>{event.state}</span>{event.trending&&<span className="managed-event-state state-published">Trending</span>}</div>
              <p>{event.organizer} · {event.organizerCountry} · {event.category}{event.platform?` · ${event.platform}`:''}</p>
              <div className="managed-event-meta"><span><CalendarClock size={13}/>{formatEventDate(event.startAt,event.timeZone)}</span><span className={`price-label price-${event.priceStatus}`}>{event.priceStatus==='verified_free'?'Verified free':event.priceStatus==='paid'?'Paid':'Price unverified'}</span></div>
            <div className="managed-event-links"><a href={event.sourceUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/>Verify source</a><a href={event.registrationUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/>Verify registration</a></div>
              <div className="managed-event-analytics"><span><Eye size={13}/>{event.analytics.views} views</span><span><Users size={13}/>{event.analytics.registrations} registrations</span><span><Plus size={13}/>{event.analytics.saves} saves</span></div>
            </div>
            <div className="managed-event-actions"><button onClick={()=>editEvent(event)} disabled={busy} aria-label={`Edit ${event.title}`}><Pencil size={14}/>Edit</button>
              {event.state!=='published'&&event.status!=='expired'&&<button className="publish-event-action" onClick={()=>void updateState(event,'published')} disabled={busy}><CheckCircle2 size={14}/>Publish</button>}
              {event.state==='published'&&<button onClick={()=>void updateState(event,'draft')} disabled={busy}>Unpublish</button>}
              {event.state==='scheduled'&&<button onClick={()=>void updateState(event,'draft')} disabled={busy}>Cancel schedule</button>}
              <button className="delete-event-action" onClick={()=>void deleteEvent(event)} disabled={busy} aria-label={`Delete ${event.title}`}><Trash2 size={14}/>Delete</button>
            </div>
          </article>)}</div>}
        {hasMore&&<button className="load-more admin-event-load" onClick={()=>setPage(value=>value+1)} disabled={loading}>Load more events</button>}
      </section>
      <Link className="inline-back" to="/"><ArrowLeft size={14}/>Back to discovery</Link>
    </section>
    <SiteFooter/>
  </main>
}
