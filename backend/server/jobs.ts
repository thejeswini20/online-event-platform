import { Queue, Worker } from 'bullmq'
import IORedis from 'ioredis'

export type ScheduledJob='sync-feeds'|'expire-events'|'send-reminders'|'refresh-pricing'|'publish-scheduled-events'
export type JobPayload={data?:Record<string,unknown>}
export type JobHandler=(job?:JobPayload)=>Promise<void>

export class BackgroundJobs {
  private readonly redisUrl?:string
  private readonly intervalMinutes:number
  private readonly pricingIntervalMinutes:number
  private readonly handlers:Record<ScheduledJob,JobHandler>
  private connection?:IORedis
  private queue?:Queue
  private worker?:Worker
  private fallbackTimer?:NodeJS.Timeout
  private schedulerSetup=false
  private mode:'starting'|'redis-bullmq'|'in-process-fallback'|'stopped'='starting'
  private readonly locks=new Set<ScheduledJob>()
  private readonly lastRun=new Map<ScheduledJob,number>()

  constructor(options:{redisUrl?:string;intervalMinutes:number;pricingIntervalMinutes:number;handlers:Record<ScheduledJob,JobHandler>}) {
    this.redisUrl=options.redisUrl
    this.intervalMinutes=options.intervalMinutes
    this.pricingIntervalMinutes=options.pricingIntervalMinutes
    this.handlers=options.handlers
  }

  getStatus() {
    return {
      mode:this.mode,
      redisConnected:this.connection?.status==='ready',
      workerRunning:this.mode==='in-process-fallback' ? Boolean(this.fallbackTimer) : Boolean(this.worker?.isRunning()),
    }
  }

  async enqueue(name:ScheduledJob,data:Record<string,unknown>={}) {
    if (this.mode==='redis-bullmq' && this.queue) {
      const job=await this.queue.add(name,data,{
        attempts:3,backoff:{type:'exponential',delay:30_000},removeOnComplete:100,removeOnFail:500,
      })
      return {jobId:job.id,mode:this.mode}
    }
    if (this.mode==='in-process-fallback') {
      void this.execute(name,{data}).catch(error=>console.error(`Manual background task ${name} failed`,error))
      return {jobId:null,mode:this.mode}
    }
    throw new Error(`Background worker is unavailable (${this.mode})`)
  }

  async start() {
    if (!this.redisUrl) {
      this.startFallback()
      return
    }
    this.connection=new IORedis(this.redisUrl,{
      maxRetriesPerRequest:null,
      retryStrategy:attempt=>Math.min(500*2**Math.min(attempt,6),30_000),
    })
    this.connection.on('error',error=>console.error('Redis connection error',error))
    this.connection.on('ready',()=>{ void this.setupRedisScheduler() })
    this.connection.on('reconnecting',()=>{
      this.schedulerSetup=false
      this.startFallback()
    })
    this.connection.on('end',()=>{
      this.schedulerSetup=false
      this.startFallback()
    })
    this.queue=new Queue('event-source-sync',{connection:this.connection})
    this.worker=new Worker('event-source-sync',async job=>{
      if (this.handlers[job.name as ScheduledJob]) await this.execute(job.name as ScheduledJob,job)
    },{connection:this.connection,concurrency:1})
    this.worker.on('failed',(job,error)=>console.error(`Background job ${job?.name} (${job?.id}) failed`,error))
    this.worker.on('error',error=>console.error('Background worker error',error))
    if (this.connection.status==='ready') await this.setupRedisScheduler()
  }

  async stop() {
    this.mode='stopped'
    if (this.fallbackTimer) clearInterval(this.fallbackTimer)
    await Promise.all([this.worker?.close(),this.queue?.close()])
    await this.connection?.quit()
  }

  private async setupRedisScheduler() {
    if (!this.queue || this.schedulerSetup || this.connection?.status!=='ready') return
    this.schedulerSetup=true
    try {
      const schedules:Array<{name:ScheduledJob;every:number}>=[
        {name:'sync-feeds',every:this.intervalMinutes*60_000},
        {name:'expire-events',every:15*60_000},
        {name:'send-reminders',every:15*60_000},
        {name:'refresh-pricing',every:this.pricingIntervalMinutes*60_000},
        {name:'publish-scheduled-events',every:60_000},
      ]
      for (const schedule of schedules) {
        await this.queue.upsertJobScheduler(schedule.name,{every:schedule.every},{
          name:schedule.name,
          data:{},
          opts:{attempts:3,backoff:{type:'exponential',delay:30_000},removeOnComplete:100,removeOnFail:500},
        })
      }
      await this.queue.add('sync-feeds',{},{
        attempts:3,backoff:{type:'exponential',delay:30_000},removeOnComplete:100,removeOnFail:500,
      })
      this.mode='redis-bullmq'
      if (this.fallbackTimer) clearInterval(this.fallbackTimer)
      this.fallbackTimer=undefined
      console.log(`BullMQ workers and schedules ready; RSS interval ${this.intervalMinutes} minutes`)
    } catch(error) {
      this.schedulerSetup=false
      console.error('Could not configure BullMQ schedules; using in-process fallback',error)
      this.startFallback()
    }
  }

  private startFallback() {
    if (this.mode==='stopped') return
    this.mode='in-process-fallback'
    if (this.fallbackTimer) return
    console.warn('Using in-process background scheduler; Redis-backed durability is unavailable')
    this.fallbackTimer=setInterval(()=>{void this.runFallbackTick()},60_000)
    if (!this.lastRun.has('refresh-pricing')) this.lastRun.set('refresh-pricing',Date.now())
    void this.runFallbackTick()
  }

  private async runFallbackTick() {
    const now=Date.now()
    const due:Array<[ScheduledJob,number]>=[
      ['sync-feeds',this.intervalMinutes*60_000],
      ['expire-events',15*60_000],
      ['send-reminders',15*60_000],
      ['refresh-pricing',this.pricingIntervalMinutes*60_000],
      ['publish-scheduled-events',60_000],
    ]
    for (const [name,interval] of due) {
      if (!this.lastRun.has(name) || now-(this.lastRun.get(name)??0)>=interval) {
        this.lastRun.set(name,now)
        try { await this.execute(name) }
        catch(error) { console.error(`Fallback task ${name} will retry on a later tick`,error) }
      }
    }
  }

  private async execute(name:ScheduledJob,job?:JobPayload) {
    if (this.locks.has(name)) return
    this.locks.add(name)
    try { await this.handlers[name](job) }
    catch(error) {
      console.error(`Background task ${name} failed`,error)
      throw error
    } finally { this.locks.delete(name) }
  }
}
