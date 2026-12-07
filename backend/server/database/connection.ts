import mongoose from 'mongoose'

export let databaseStatus=process.env.MONGODB_URI?'connecting':'not_configured'

type DatabaseInitializers={
  initializeModels:()=>Promise<void>
  initializeBackgroundJobs:()=>Promise<void>
}

let retryActive=false
let listenersRegistered=false

export function startMongoConnection(initializers:DatabaseInitializers) {
  const uri=process.env.MONGODB_URI
  if (!uri) {
    console.error('MongoDB is not configured; set MONGODB_URI to enable database-backed APIs')
    return
  }

  if (!listenersRegistered) {
    listenersRegistered=true
    mongoose.connection.on('connected',()=>{
      databaseStatus='connected'
      console.info('MongoDB connection established')
      void initializers.initializeModels().then(()=>initializers.initializeBackgroundJobs())
    })
    mongoose.connection.on('disconnected',()=>{
      databaseStatus='disconnected'
      console.error('MongoDB connection lost; Mongoose will reconnect and onlineworkshop.in will retry')
      void connectMongoWithRetry(uri,initializers)
    })
    mongoose.connection.on('error',error=>{
      databaseStatus='disconnected'
      console.error('MongoDB connection error',error)
    })
  }

  void connectMongoWithRetry(uri,initializers)
}

async function connectMongoWithRetry(uri:string,initializers:DatabaseInitializers) {
  if (retryActive) return
  retryActive=true
  let backoffMs=1_000
  try {
    while (mongoose.connection.readyState!==1) {
      try {
        await mongoose.connect(uri,{
          serverSelectionTimeoutMS:5_000,
          connectTimeoutMS:5_000,
          maxPoolSize:20,
          bufferCommands:false,
        })
        databaseStatus='connected'
        await initializers.initializeModels()
        await initializers.initializeBackgroundJobs()
        return
      } catch(error) {
        databaseStatus='disconnected'
        console.error(`MongoDB connection failed; retrying in ${Math.round(backoffMs/1000)} seconds`,error)
        await new Promise(resolve=>setTimeout(resolve,backoffMs))
        backoffMs=Math.min(backoffMs*2,30_000)
      }
    }
  } finally { retryActive=false }
}
