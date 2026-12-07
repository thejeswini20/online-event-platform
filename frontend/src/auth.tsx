import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { apiFetch } from './api'

export type SessionUser={id:string;name:string;email:string;role:'user'|'learner'|'admin'|'organizer';interests:string[]}

type AuthContextValue={
  user:SessionUser|null
  loading:boolean
  login:(email:string,password:string)=>Promise<void>
  register:(name:string,email:string,password:string,role:'learner'|'organizer')=>Promise<void>
  logout:()=>Promise<void>
  refresh:()=>Promise<void>
}

const AuthContext=createContext<AuthContextValue|null>(null)

async function request(path:string,options:RequestInit={}) {
  const response=await apiFetch(path,{...options,headers:{'Content-Type':'application/json',...options.headers}})
  const body=await response.json().catch(()=>({}))
  if (!response.ok) throw new Error(body.error||'Request failed')
  return body
}

export function AuthProvider({children}:{children:ReactNode}) {
  const [user,setUser]=useState<SessionUser|null>(null)
  const [loading,setLoading]=useState(true)

  async function refresh() {
    try {
      const body=await request('/api/auth/me',{headers:{}})
      setUser(body.user)
    } catch { setUser(null) }
    finally { setLoading(false) }
  }

  useEffect(()=>{void refresh()},[])

  async function login(email:string,password:string) {
    const body=await request('/api/auth/login',{method:'POST',body:JSON.stringify({email,password})})
    setUser(body.user)
  }

  async function register(name:string,email:string,password:string,role:'learner'|'organizer') {
    const body=await request('/api/auth/register',{method:'POST',body:JSON.stringify({name,email,password,role})})
    setUser(body.user)
  }

  async function logout() {
    await request('/api/auth/logout',{method:'POST',headers:{}})
    setUser(null)
  }

  return <AuthContext.Provider value={{user,loading,login,register,logout,refresh}}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const auth=useContext(AuthContext)
  if (!auth) throw new Error('useAuth must be used inside AuthProvider')
  return auth
}

export function ProtectedRoute({children,role}:{children:ReactNode;role?:'admin'|'organizer'}) {
  const {user,loading}=useAuth()
  const location=useLocation()
  if (loading) return <div className="route-loading">Loading your secure session…</div>
  if (!user) return <Navigate to={role==='admin'?'/admin/login':'/login'} replace state={{from:location.pathname}}/>
  if (role&&user.role!==role) return <Navigate to="/profile" replace/>
  return children
}

export async function apiRequest(path:string,options:RequestInit={}) {
  return request(path,options)
}
