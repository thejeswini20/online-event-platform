import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, CheckCircle2, CircleAlert, LoaderCircle, Play, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { apiRequest } from './auth'
import { apiFetch } from './api'
import { AdminSubnav, SiteFooter, SiteHeader } from './Layout'

type FeedSource={
  _id:string;name:string;url:string;country:string;region?:string;continent:string;timeZone:string
  organizer?:string;category?:string;onlineOnly:boolean;enabled:boolean;importedCount:number
  lastSyncAt?:string;lastSyncStatus?:string;lastSyncError?:string;lastTestAt?:string;lastTestStatus?:string
  latestSync?:{status:string;completedAt?:string;accepted:number;error?:string}|null
}

type Provider={name:string;status:string;reason:string}
type PendingEvent={
  _id:string;title:string;description?:string;organizer:string;organizerCountry:string;category:string
  startAt:string;timeZone:string;sourceName:string;sourceUrl:string;registrationUrl:string
  submittedBy?:{name:string;email:string}
}

async function readHealthStatus(response:Response):Promise<{providers?:Provider[]}> {
  const body=await response.json() as {providers?:Provider[];error?:string}
  if (!response.ok&&response.status!==503) {
    throw new Error(body.error||`Health request failed (${response.status}).`)
  }
  return body
}

export function AdminScreen() {
  const [sources,setSources]=useState<FeedSource[]>([])
  const [pending,setPending]=useState<PendingEvent[]>([])
  const [evidence,setEvidence]=useState<Record<string,string>>({})
  const [providers,setProviders]=useState<Provider[]>([])
  const [stats,setStats]=useState<Record<string,unknown>>({})
  const [name,setName]=useState('')
  const [url,setUrl]=useState('')
  const [country,setCountry]=useState('')
  const [region,setRegion]=useState('')
  const [continent,setContinent]=useState('')
  const [timeZone,setTimeZone]=useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [organizer,setOrganizer]=useState('')
  const [category,setCategory]=useState('')
  const [onlineOnly,setOnlineOnly]=useState(false)
  const [feedEnabled,setFeedEnabled]=useState(true)
  const [editingId,setEditingId]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')

  async function load() {
    setError('')
    try {
      const [sourceData,health,eventData]=await Promise.all([
        apiRequest('/api/admin/sources'),
        apiFetch('/api/health').then(readHealthStatus),
        apiRequest('/api/admin/events/pending'),
      ])
      setSources(sourceData.sources)
      setPending(eventData.events)
      setProviders(health.providers??[])
      const result=await apiRequest('/api/admin/stats')
      setStats(result)
    } catch(requestError) {setError(requestError instanceof Error?requestError.message:'Unable to load admin data.')}
  }

  useEffect(()=>{
    void load()
    const refresh=window.setInterval(()=>{
      if (document.visibilityState==='visible') void load()
    },30_000)
    return ()=>window.clearInterval(refresh)
  },[])

  async function reviewSubmission(event:PendingEvent,decision:'approve'|'reject',priceStatus?:'verified_free'|'unverified'|'paid') {
    const priceEvidence=evidence[event._id]?.trim()
    if (decision==='approve'&&priceStatus==='verified_free'&&!priceEvidence) {
      setError('Add the official pricing evidence before verifying a submission as free.')
      return
    }
    if (decision==='reject'&&!window.confirm(`Reject "${event.title}"? It will remain hidden from discovery.`)) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest(`/api/admin/events/${event._id}/review`,{
        method:'PATCH',
        body:JSON.stringify({decision,priceStatus,priceEvidence:priceStatus==='verified_free'?priceEvidence:undefined}),
      })
      setMessage(decision==='reject'?'Submission rejected.':priceStatus==='verified_free'?'Workshop approved and free admission verified.':`Workshop approved with pricing marked ${priceStatus==='paid'?'paid':'unverified'}.`)
      setEvidence(current=>{const next={...current};delete next[event._id];return next})
      await load()
    } catch(requestError) {setError(requestError instanceof Error?requestError.message:'Unable to review this submission.')}
    finally {setBusy(false)}
  }

  async function createSource(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await apiRequest(editingId?`/api/admin/sources/${editingId}`:'/api/admin/sources',{method:editingId?'PATCH':'POST',body:JSON.stringify({
        name,url,country,region:region||undefined,continent,timeZone,organizer:organizer||undefined,
        category:category||undefined,onlineOnly,enabled:feedEnabled,
      })})
      setName('');setUrl('');setCountry('');setRegion('');setOrganizer('');setCategory('');setEditingId('');setFeedEnabled(true)
      setMessage(editingId?'Feed updated.':'Feed added. Test it before enabling synchronization.')
      await load()
    } catch(requestError) {setError(requestError instanceof Error?requestError.message:'Could not create feed.')}
    finally {setBusy(false)}
  }

  async function action(source:FeedSource,operation:'test'|'sync'|'toggle'|'delete'|'edit') {
    if (operation==='edit') {
      setName(source.name);setUrl(source.url);setCountry(source.country);setRegion(source.region||'')
      setContinent(source.continent);setTimeZone(source.timeZone);setOrganizer(source.organizer||'')
      setCategory(source.category||'');setOnlineOnly(source.onlineOnly);setEditingId(source._id);setFeedEnabled(source.enabled)
      window.scrollTo({top:0,behavior:'smooth'})
      return
    }
    setBusy(true)
    setMessage('')
    setError('')
    try {
      if (operation==='test') {
        const result=await apiRequest(`/api/admin/sources/${source._id}/test`,{method:'POST',body:'{}'})
        setMessage(`Feed test passed: ${result.events} events; ${result.verifiedFree} explicitly free, ${result.unverified} unverified, ${result.paid} paid.`)
      } else if (operation==='sync') {
        const result=await apiRequest(`/api/admin/sources/${source._id}/sync`,{method:'POST',body:'{}'})
        setMessage(`Sync ${result.status}. Background mode: ${result.mode}.`)
      } else if (operation==='toggle') {
        await apiRequest(`/api/admin/sources/${source._id}`,{method:'PATCH',body:JSON.stringify({enabled:!source.enabled})})
        setMessage(source.enabled?'Feed disabled.':'Feed enabled.')
      } else {
        if (!window.confirm(`Disable and remove "${source.name}"? Its currently listed events will be hidden.`)) return
        await apiRequest(`/api/admin/sources/${source._id}`,{method:'DELETE'})
        setMessage('Feed removed and its imported listings hidden.')
      }
      await load()
    } catch(requestError) {setError(requestError instanceof Error?requestError.message:'Feed action failed.')}
    finally {setBusy(false)}
  }

  return <main className="account-page admin-page">
    <SiteHeader/>
    <section className="admin-content">
      <AdminSubnav/>
      <div className="admin-heading"><div><p className="admin-eyebrow">ADMINISTRATION</p><h1>Source operations</h1><p>Manage trusted RSS and Atom feeds. This dashboard refreshes every 30 seconds. Provider APIs remain disconnected until authorized adapters are implemented.</p></div><button className="reload-btn" onClick={()=>void load()}><RefreshCw size={15}/>Refresh</button></div>
      {(error||message)&&<div className={`form-message ${error?'form-error':'form-success'}`} role={error?'alert':'status'}>{error||message}</div>}
      <div className="admin-metrics">
        <div><span>Events stored</span><strong>{String(stats.events??'—')}</strong></div>
        <div><span>Users</span><strong>{String(stats.users??'—')}</strong></div>
        <div><span>Duplicate skips</span><strong>{String(stats.duplicates??'—')}</strong></div>
        <div><span>Failed sync attempts</span><strong>{String(stats.failedSyncs??'—')}</strong></div>
      </div>

      <section className="admin-panel pending-review-panel">
        <div className="admin-panel-title"><CheckCircle2 size={17}/><div><h2>Workshop submissions <span className="pending-count">{pending.length}</span></h2><p>Confirm the source and pricing before approving online workshops for public discovery.</p></div></div>
        {!pending.length?<div className="empty-admin">No event submissions are waiting for review.</div>:
          <div className="pending-submissions">{pending.map(event=><article className="pending-submission" key={event._id}>
            <div className="pending-event-heading"><div><h3>{event.title}</h3><span>{event.organizer} · {event.organizerCountry} · {event.category}</span></div><time>{new Date(event.startAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:event.timeZone})} ({event.timeZone})</time></div>
            {event.description&&<p className="pending-description">{event.description}</p>}
            <div className="pending-links"><a href={event.sourceUrl} target="_blank" rel="noreferrer">Official source: {event.sourceName}</a><a href={event.registrationUrl} target="_blank" rel="noreferrer">Registration page</a></div>
            <small className="pending-submitter">Submitted by {event.submittedBy?.name||'Unknown'}{event.submittedBy?.email?` · ${event.submittedBy.email}`:''}</small>
            <label className="evidence-field">Official pricing evidence<textarea value={evidence[event._id]||''} onChange={change=>setEvidence(current=>({...current,[event._id]:change.target.value}))} maxLength={3000} rows={2} placeholder="Describe the official page’s zero-cost registration evidence."/></label>
            <div className="review-actions">
              <button className="verify-submission" disabled={busy} onClick={()=>void reviewSubmission(event,'approve','verified_free')}><CheckCircle2 size={14}/>Verify free & publish</button>
              <button disabled={busy} onClick={()=>void reviewSubmission(event,'approve','unverified')}>Approve · price unclear</button>
              <button disabled={busy} onClick={()=>void reviewSubmission(event,'approve','paid')}>Mark paid</button>
              <button className="reject-submission" disabled={busy} onClick={()=>void reviewSubmission(event,'reject')}>Reject</button>
            </div>
          </article>)}</div>}
      </section>

      <div className="admin-grid">
        <section className="admin-panel">
          <div className="admin-panel-title"><Plus size={17}/><div><h2>{editingId?'Edit RSS/Atom feed':'Add an RSS/Atom feed'}</h2><p>Use a source you are authorized to integrate.</p></div></div>
          <form className="feed-form" onSubmit={createSource}>
            <label>Source name<input value={name} onChange={event=>setName(event.target.value)} minLength={2} maxLength={200} required/></label>
            <label>HTTPS feed URL<input type="url" value={url} onChange={event=>setUrl(event.target.value)} placeholder="https://…" required/></label>
            <div className="two-fields"><label>Organizer country<input value={country} onChange={event=>setCountry(event.target.value)} required/></label><label>Continent<input value={continent} onChange={event=>setContinent(event.target.value)} placeholder="Asia" required/></label></div>
            <div className="two-fields"><label>Region (optional)<input value={region} onChange={event=>setRegion(event.target.value)}/></label><label>IANA time zone<input value={timeZone} onChange={event=>setTimeZone(event.target.value)} required/></label></div>
            <div className="two-fields"><label>Organizer default<input value={organizer} onChange={event=>setOrganizer(event.target.value)}/></label><label>Category default<input value={category} onChange={event=>setCategory(event.target.value)}/></label></div>
            <label className="preference-check"><input type="checkbox" checked={onlineOnly} onChange={event=>setOnlineOnly(event.target.checked)}/>This feed exclusively lists online events</label>
            <label className="preference-check"><input type="checkbox" checked={feedEnabled} onChange={event=>setFeedEnabled(event.target.checked)}/>Enable automatic synchronization</label>
            <button className="auth-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={15}/>:<Plus size={15}/>} {editingId?'Save feed':'Add feed'}</button>
            {editingId&&<button type="button" className="reload-btn" onClick={()=>{setEditingId('');setName('');setUrl('');setCountry('');setRegion('');setOrganizer('');setCategory('')}}>Cancel edit</button>}
          </form>
        </section>

        <section className="admin-panel">
          <div className="admin-panel-title"><CircleAlert size={17}/><div><h2>Vendor integrations</h2><p>No unsupported API endpoint is called or marked connected.</p></div></div>
          <div className="provider-list">{providers.map(provider=><div className="provider-row" key={provider.name}>
            <span className="provider-state"><CircleAlert size={14}/>{provider.status.replaceAll('_',' ')}</span><strong>{provider.name}</strong><small>{provider.reason}</small>
          </div>)}</div>
        </section>
      </div>

      <section className="admin-panel source-admin-panel">
        <div className="admin-panel-title"><RefreshCw size={17}/><div><h2>Configured feeds</h2><p>Last successful synchronization and source-level import counts.</p></div></div>
        {!sources.length?<div className="empty-admin">No database-managed feeds yet. Add one above; no sample data is seeded.</div>:
          <div className="managed-feeds">{sources.map(source=><article className="managed-feed" key={source._id}>
            <div className="managed-feed-info"><div className="managed-feed-title"><strong>{source.name}</strong><span className={`feed-state ${source.enabled?'enabled':'disabled'}`}>{source.enabled?'Enabled':'Disabled'}</span></div>
              <span>{source.country} · {source.region||source.continent} · {source.category||'All categories'}</span>
              <a href={source.url} target="_blank" rel="noreferrer">{source.url}</a>
              <small>Last sync: {source.lastSyncAt?new Date(source.lastSyncAt).toLocaleString():'Never'} · {source.lastSyncStatus||'not synced'} · {source.importedCount} accepted</small>
              {source.lastSyncError&&<small className="source-error">{source.lastSyncError}</small>}
            </div>
            <div className="managed-feed-actions">
              <button onClick={()=>void action(source,'test')} disabled={busy}><CheckCircle2 size={14}/>Test</button>
              <button onClick={()=>void action(source,'edit')} disabled={busy}>Edit</button>
              <button onClick={()=>void action(source,'sync')} disabled={busy}><Play size={14}/>Sync</button>
              <button onClick={()=>void action(source,'toggle')} disabled={busy}>{source.enabled?'Disable':'Enable'}</button>
              <button className="remove-feed" onClick={()=>void action(source,'delete')} disabled={busy}><Trash2 size={14}/>Remove</button>
            </div>
          </article>)}</div>}
      </section>
      <Link className="inline-back" to="/"><ArrowLeft size={14}/>Back to discovery</Link>
    </section>
    <SiteFooter/>
  </main>
}
