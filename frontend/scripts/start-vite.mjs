import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'

const env=loadEnv('development',process.cwd(),'')
const port=Number(env.PORT)||3001
const backendOrigin=env.BACKEND_URL||`http://localhost:${port}`
const healthUrl=new URL('/api/health',backendOrigin)
const deadline=Date.now()+20_000
let backendReady=false
let lastReadiness='no health response received'

while (Date.now()<deadline) {
  try {
    const response=await fetch(healthUrl,{signal:AbortSignal.timeout(1000)})
    const health=await response.json()
    if (health.api==='connected'&&health.mongodb?.status==='connected'&&health.mongodb?.indexes==='ready') {
      backendReady=true
      break
    }
    lastReadiness=`HTTP ${response.status}; API ${health.api||'unknown'}, MongoDB ${health.mongodb?.status||'unknown'}, indexes ${health.mongodb?.indexes||'unknown'}`
  } catch(error) {
    lastReadiness=error instanceof Error?error.message:String(error)
  }
  await new Promise(resolve=>setTimeout(resolve,250))
}

if (backendReady) {
  console.info(`API ready at ${backendOrigin}; starting Vite.`)
} else {
  console.warn(`API did not become ready at ${backendOrigin} within 20 seconds (${lastReadiness}); frontend API requests may fail.`)
}

const viteEntry=fileURLToPath(import.meta.resolve('vite'))
const vitePath=resolve(dirname(viteEntry),'../../bin/vite.js')
const vite=spawn(process.execPath,[vitePath,'--host','0.0.0.0'],{stdio:'inherit',env:process.env})
let stopping=false

for (const signal of ['SIGINT','SIGTERM']) {
  process.on(signal,()=>{
    stopping=true
    vite.kill(signal)
  })
}

vite.on('error',error=>{
  console.error('Unable to start Vite.',error)
  process.exitCode=1
})
vite.on('exit',(code,signal)=>{
  if (stopping) process.exit(0)
  process.exitCode=code??(signal?1:0)
})
