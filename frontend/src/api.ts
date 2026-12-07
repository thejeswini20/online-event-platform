import { resolveApiUrl } from './api-url'

export async function apiFetch(path:string,options:RequestInit={}) {
  const url=resolveApiUrl(path,import.meta.env.VITE_API_URL||'',import.meta.env.PROD)
  return fetch(url,{...options,credentials:'include'})
}
