export function resolveApiUrl(path:string,configuredBaseUrl:string,isProduction:boolean) {
  if (!path.startsWith('/api/')) throw new Error('API requests must use an /api/ path.')

  const baseUrl=configuredBaseUrl.trim().replace(/\/+$/,'')
  if (!baseUrl) {
    if (isProduction) throw new Error('Set VITE_API_URL to the deployed backend origin and rebuild the frontend.')
    return path
  }

  let parsed:URL
  try { parsed=new URL(baseUrl) }
  catch { throw new Error('VITE_API_URL must be an absolute backend origin, such as https://api.example.com.') }
  if (!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash) {
    throw new Error('VITE_API_URL must be a backend origin without credentials, path, query, or fragment.')
  }
  if (isProduction&&(parsed.protocol!=='https:'||['localhost','127.0.0.1','0.0.0.0','::1'].includes(parsed.hostname))) {
    throw new Error('Production VITE_API_URL must use the public HTTPS backend URL, not localhost.')
  }

  return `${baseUrl}${path}`
}
