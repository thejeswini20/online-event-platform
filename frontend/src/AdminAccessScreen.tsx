import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, CheckCircle2, LoaderCircle, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { apiRequest } from './auth'
import { AdminSubnav, SiteFooter, SiteHeader } from './Layout'

type AdminUser={_id:string;name:string;email:string;role:string;isActive:boolean;createdAt:string}
type Category={_id:string;name:string;description?:string;icon?:string;active:boolean;sortOrder:number}

function AdminHeader() {
  return <SiteHeader/>
}

export function AdminUsersScreen() {
  const [users,setUsers]=useState<AdminUser[]>([])
  const [search,setSearch]=useState('')
  const [role,setRole]=useState('all')
  const [loading,setLoading]=useState(true)
  const [busyId,setBusyId]=useState('')
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const params=new URLSearchParams()
      if (search.trim()) params.set('search',search.trim())
      if (role!=='all') params.set('role',role)
      const result=await apiRequest(`/api/admin/users?${params}`)
      setUsers(result.users)
    } catch(requestError) {
      setError(requestError instanceof Error?requestError.message:'Unable to load users.')
    } finally {setLoading(false)}
  }

  useEffect(()=>{
    const timer=setTimeout(()=>void load(),200)
    const refresh=window.setInterval(()=>{
      if (document.visibilityState==='visible') void load()
    },30_000)
    return ()=>{clearTimeout(timer);window.clearInterval(refresh)}
  },[search,role])

  async function updateRole(user:AdminUser,nextRole:string) {
    setBusyId(user._id)
    setError('')
    setMessage('')
    try {
      const result=await apiRequest(`/api/admin/users/${user._id}/role`,{method:'PATCH',body:JSON.stringify({role:nextRole})})
      setUsers(current=>current.map(item=>item._id===user._id?result.user:item))
      setMessage(`${user.name} is now ${nextRole}.`)
    } catch(requestError) {
      setError(requestError instanceof Error?requestError.message:'Could not update this account.')
    } finally {setBusyId('')}
  }

  return <main className="account-page admin-access-page">
    <AdminHeader/>
    <section className="admin-access-shell">
      <AdminSubnav/>
      <header className="organizer-heading"><div><p className="admin-eyebrow">ADMINISTRATION</p><h1>User management</h1><p>Review learner and organiser accounts, and assign access roles.</p></div></header>
      <div className="admin-access-tools">
        <label className="admin-search"><Search size={16}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search name or email"/></label>
        <label>Role<select value={role} onChange={event=>setRole(event.target.value)}><option value="all">All roles</option><option value="learner">Learner</option><option value="organizer">Organiser</option><option value="admin">Admin</option></select></label>
      </div>
      {error&&<div className="form-message form-error" role="alert">{error}</div>}
      {message&&<div className="form-message form-success" role="status"><CheckCircle2 size={16}/>{message}</div>}
      {loading?<div className="route-loading"><LoaderCircle className="spin"/>Loading accounts…</div>:users.length===0?<div className="empty-state"><h2>No accounts found</h2><p>Try a different search or role filter.</p></div>:
        <div className="admin-user-table-wrap"><table className="admin-user-table"><thead><tr><th>Account</th><th>Joined</th><th>Role</th><th>Status</th></tr></thead><tbody>
          {users.map(user=><tr key={user._id}><td><strong>{user.name}</strong><span>{user.email}</span></td><td>{new Date(user.createdAt).toLocaleDateString()}</td><td><select aria-label={`Role for ${user.name}`} value={user.role==='user'?'learner':user.role} disabled={busyId===user._id} onChange={event=>void updateRole(user,event.target.value)}><option value="learner">Learner</option><option value="organizer">Organiser</option><option value="admin">Admin</option></select></td><td><span className={`workshop-status ${user.isActive?'status-approved':'status-rejected'}`}>{user.isActive?'Active':'Disabled'}</span></td></tr>)}
        </tbody></table></div>}
    </section>
    <SiteFooter/>
  </main>
}

export function AdminCategoriesScreen() {
  const [categories,setCategories]=useState<Category[]>([])
  const [name,setName]=useState('')
  const [description,setDescription]=useState('')
  const [icon,setIcon]=useState('')
  const [sortOrder,setSortOrder]=useState('0')
  const [active,setActive]=useState(true)
  const [editingId,setEditingId]=useState('')
  const [loading,setLoading]=useState(true)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const result=await apiRequest('/api/admin/categories')
      setCategories(result.categories)
    } catch(requestError) {
      setError(requestError instanceof Error?requestError.message:'Unable to load categories.')
    } finally {setLoading(false)}
  }

  useEffect(()=>{
    void load()
    const refresh=window.setInterval(()=>{
      if (document.visibilityState==='visible') void load()
    },30_000)
    return ()=>window.clearInterval(refresh)
  },[])

  function edit(category:Category) {
    setEditingId(category._id)
    setName(category.name)
    setDescription(category.description||'')
    setIcon(category.icon||'')
    setSortOrder(String(category.sortOrder||0))
    setActive(category.active)
    setMessage('')
  }

  function clearForm() {
    setEditingId('')
    setName('')
    setDescription('')
    setIcon('')
    setSortOrder('0')
    setActive(true)
  }

  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const payload={name:name.trim(),description:description.trim()||undefined,icon:icon.trim()||undefined,sortOrder:Number(sortOrder),active}
      const result=await apiRequest(editingId?`/api/admin/categories/${editingId}`:'/api/admin/categories',{
        method:editingId?'PUT':'POST',body:JSON.stringify(payload),
      })
      if (editingId) setCategories(current=>current.map(item=>item._id===editingId?result.category:item))
      else setCategories(current=>[...current,result.category].sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name)))
      setMessage(editingId?'Category updated.':'Category created.')
      clearForm()
    } catch(requestError) {
      setError(requestError instanceof Error?requestError.message:'Could not save this category.')
    } finally {setBusy(false)}
  }

  async function archive(category:Category) {
    setError('')
    setMessage('')
    try {
      const result=await apiRequest(`/api/admin/categories/${category._id}`,{method:'DELETE'})
      if (result.category) setCategories(current=>current.map(item=>item._id===category._id?result.category:item))
      else setCategories(current=>current.filter(item=>item._id!==category._id))
      setMessage(result.archived?'Category archived because workshops still use it.':'Category deleted.')
    } catch(requestError) {
      setError(requestError instanceof Error?requestError.message:'Could not remove this category.')
    }
  }

  return <main className="account-page admin-access-page">
    <AdminHeader/>
    <section className="admin-access-shell">
      <AdminSubnav/>
      <header className="organizer-heading"><div><p className="admin-eyebrow">ADMINISTRATION</p><h1>Category management</h1><p>Manage discovery categories and their presentation order.</p></div></header>
      {error&&<div className="form-message form-error" role="alert">{error}</div>}
      {message&&<div className="form-message form-success" role="status"><CheckCircle2 size={16}/>{message}</div>}
      <div className="category-admin-layout">
        <form className="category-admin-form" onSubmit={save}>
          <h2>{editingId?'Edit category':'Add category'}</h2>
          <label>Name<input value={name} onChange={event=>setName(event.target.value)} minLength={2} maxLength={80} required/></label>
          <label>Description<textarea value={description} onChange={event=>setDescription(event.target.value)} rows={3} maxLength={500}/></label>
          <div className="submission-two-fields"><label>Icon key<input value={icon} onChange={event=>setIcon(event.target.value)} maxLength={80} placeholder="brain"/></label><label>Sort order<input type="number" min={0} max={1000} value={sortOrder} onChange={event=>setSortOrder(event.target.value)} required/></label></div>
          <label className="preference-check"><input type="checkbox" checked={active} onChange={event=>setActive(event.target.checked)}/>Visible in discovery</label>
          <button className="auth-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={16}/>:editingId?<Pencil size={15}/>:<Plus size={16}/>} {editingId?'Save category':'Create category'}<ArrowRight size={15}/></button>
          {editingId&&<button type="button" className="text-button" onClick={clearForm}>Cancel edit</button>}
        </form>
        <section className="category-admin-list"><h2>Categories ({categories.filter(item=>item.active).length} active)</h2>
          {loading?<div className="route-loading"><LoaderCircle className="spin"/>Loading categories…</div>:categories.length===0?<p className="muted-copy">No categories have been created.</p>:
            categories.map(category=><article className="category-admin-row" key={category._id}><div><strong>{category.name}</strong><span>{category.description||'No description'} · {category.active?'Visible':'Archived'}</span></div><div><button type="button" aria-label={`Edit ${category.name}`} onClick={()=>edit(category)}><Pencil size={14}/></button><button type="button" aria-label={`Delete ${category.name}`} onClick={()=>void archive(category)}><Trash2 size={14}/></button></div></article>)}
        </section>
      </div>
    </section>
    <SiteFooter/>
  </main>
}
