import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  name: { type:String, required:true, trim:true },
  email: { type:String, required:true, unique:true, lowercase:true, index:true },
  passwordHash: { type:String, required:true },
  role: { type:String, enum:['user','learner','admin','organizer'], default:'learner', index:true },
  isActive: { type:Boolean, default:true, index:true },
  interests: [{ type:String }],
  savedEvents: [{ type:mongoose.Schema.Types.ObjectId, ref:'Event' }],
  resetTokenHash: String,
  resetTokenExpiresAt: Date,
}, { timestamps:true })

const eventSchema = new mongoose.Schema({
  title: { type:String, required:true, trim:true, index:true },
  description: String,
  organizer: { type:String, required:true, trim:true },
  organizerCountry: { type:String, required:true, index:true },
  organizerRegion: String,
  continent: { type:String, required:true, index:true },
  participantCountries: [{ type:String }],
  participantScope: { type:String, enum:['global','international','country','unspecified'], default:'unspecified' },
  category: { type:String, required:true, index:true },
  startAt: { type:Date, required:true, index:true },
  endAt: Date,
  deadline: Date,
  timeZone: { type:String, required:true },
  platform: String,
  online: { type:Boolean, required:true, default:true, index:true },
  registrationUrl: { type:String, required:true },
  cover: String,
  priceStatus: { type:String, enum:['verified_free','unverified','paid'], required:true, index:true },
  priceEvidence: String,
  priceEvidenceSource: String,
  priceVerifiedAt: Date,
  sourceName: { type:String, required:true },
  sourceId: { type:mongoose.Schema.Types.ObjectId, ref:'EventSource', index:true },
  sourceUrl: { type:String, required:true },
  sourceFeedUrl: String,
  status: { type:String, enum:['pending','draft','scheduled','approved','rejected','expired','cancelled'], default:'approved', index:true },
  publishAt: Date,
  submittedBy: { type:mongoose.Schema.Types.ObjectId, ref:'User', index:true },
  speakers: [{ _id:false,name:{type:String,required:true},role:String,bio:String }],
  agenda: [{ _id:false,time:String,title:{type:String,required:true},description:String }],
  viewCount: { type:Number, default:0 },
  beginnerFriendly: Boolean,
  certificateAvailable: Boolean,
  studentEligible: Boolean,
  professionalEligible: Boolean,
  difficulty: { type:String, enum:['Beginner','Intermediate','Advanced'], default:'Beginner', index:true },
  durationMinutes: Number,
  whatYouLearn: [{ type:String }],
  prerequisites: [{ type:String }],
  recordingAvailable: Boolean,
  featured: { type:Boolean, default:false, index:true },
  trending: { type:Boolean, default:false, index:true },
  editorsPick: { type:Boolean, default:false, index:true },
  sponsored: { type:Boolean, default:false, index:true },
}, { timestamps:true })
eventSchema.index({ sourceUrl:1 }, { unique:true, sparse:true })
eventSchema.index({ title:1, organizer:1, startAt:1 }, { unique:true, sparse:true })
eventSchema.index({ priceStatus:1, online:1, status:1, startAt:1 })
eventSchema.index({ status:1, publishAt:1 })

const eventImageSchema=new mongoose.Schema({
  contentType:{type:String,enum:['image/jpeg','image/png','image/webp','image/gif'],required:true},
  data:{type:Buffer,required:true},
  uploadedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},
},{timestamps:true})

const categorySchema=new mongoose.Schema({
  name:{type:String,required:true,trim:true,unique:true,index:true},
  slug:{type:String,required:true,trim:true,unique:true,index:true},
  description:{type:String,trim:true,maxlength:500},
  icon:{type:String,trim:true,maxlength:80},
  active:{type:Boolean,default:true,index:true},
  sortOrder:{type:Number,default:0},
},{timestamps:true})

const newsletterSubscriberSchema=new mongoose.Schema({
  email:{type:String,required:true,lowercase:true,trim:true,unique:true,index:true},
  active:{type:Boolean,default:true,index:true},
},{timestamps:true})

const registrationSchema = new mongoose.Schema({
  user: { type:mongoose.Schema.Types.ObjectId, ref:'User', required:true, index:true },
  event: { type:mongoose.Schema.Types.ObjectId, ref:'Event', required:true, index:true },
  status: { type:String, enum:['interested','registered','external_registered','cancelled'], default:'interested' },
  externallyConfirmed: { type:Boolean, default:false },
}, { timestamps:true })
registrationSchema.index({ user:1, event:1 }, { unique:true })

const syncLogSchema = new mongoose.Schema({
  sourceId: { type:mongoose.Schema.Types.ObjectId, ref:'EventSource', index:true },
  sourceName: { type:String, required:true, index:true },
  feedUrl: { type:String, required:true },
  status: { type:String, enum:['running','succeeded','failed'], required:true, index:true },
  fetched: { type:Number, default:0 },
  accepted: { type:Number, default:0 },
  inserted: { type:Number, default:0 },
  updated: { type:Number, default:0 },
  verifiedFree: { type:Number, default:0 },
  priceUnverified: { type:Number, default:0 },
  paid: { type:Number, default:0 },
  duplicates: { type:Number, default:0 },
  error: String,
  startedAt: { type:Date, required:true },
  completedAt: Date,
}, { timestamps:true })

const eventSourceSchema = new mongoose.Schema({
  name: { type:String, required:true, trim:true },
  url: { type:String, required:true, unique:true, trim:true },
  country: { type:String, required:true, trim:true, index:true },
  region: { type:String, trim:true },
  continent: { type:String, required:true, trim:true, index:true },
  timeZone: { type:String, required:true },
  organizer: { type:String, trim:true },
  category: { type:String, trim:true },
  onlineOnly: { type:Boolean, default:false },
  enabled: { type:Boolean, default:true, index:true },
  lastTestAt: Date,
  lastTestStatus: { type:String, enum:['succeeded','failed'] },
  lastTestError: String,
  lastSyncAt: Date,
  lastSyncStatus: { type:String, enum:['succeeded','failed'] },
  lastSyncError: String,
  importedCount: { type:Number, default:0 },
  deletedAt: Date,
}, { timestamps:true })

const notificationSchema = new mongoose.Schema({
  user: { type:mongoose.Schema.Types.ObjectId, ref:'User', required:true, index:true },
  event: { type:mongoose.Schema.Types.ObjectId, ref:'Event', index:true },
  type: { type:String, enum:['deadline','upcoming','new_event','event_update','system'], required:true },
  title: { type:String, required:true },
  message: { type:String, required:true },
  readAt: Date,
  emailStatus: { type:String, enum:['not_requested','pending','accepted','failed'], default:'not_requested' },
  emailError: String,
  dedupeKey: { type:String, unique:true, sparse:true },
}, { timestamps:true })
notificationSchema.index({user:1,createdAt:-1})

const preferenceSchema = new mongoose.Schema({
  user: { type:mongoose.Schema.Types.ObjectId, ref:'User', required:true, unique:true },
  country: String,
  timeZone: String,
  categories: [{ type:String }],
  emailEnabled: { type:Boolean, default:false },
  inAppEnabled: { type:Boolean, default:true },
  deadlineReminders: { type:Boolean, default:true },
  upcomingReminders: { type:Boolean, default:true },
  newEventAlerts: { type:Boolean, default:true },
}, { timestamps:true })

export const User = mongoose.models.User || mongoose.model('User',userSchema)
export const Event = mongoose.models.Event || mongoose.model('Event',eventSchema)
export const Registration = mongoose.models.Registration || mongoose.model('Registration',registrationSchema)
export const SyncLog = mongoose.models.SyncLog || mongoose.model('SyncLog',syncLogSchema)
export const EventSource = mongoose.models.EventSource || mongoose.model('EventSource',eventSourceSchema)
export const Notification = mongoose.models.Notification || mongoose.model('Notification',notificationSchema)
export const UserPreference = mongoose.models.UserPreference || mongoose.model('UserPreference',preferenceSchema)
export const EventImage = mongoose.models.EventImage || mongoose.model('EventImage',eventImageSchema)
export const Category = mongoose.models.Category || mongoose.model('Category',categorySchema)
export const NewsletterSubscriber = mongoose.models.NewsletterSubscriber || mongoose.model('NewsletterSubscriber',newsletterSubscriberSchema)
