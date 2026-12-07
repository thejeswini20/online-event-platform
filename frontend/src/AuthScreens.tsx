import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CalendarDays, GraduationCap, LoaderCircle, LockKeyhole, Moon, Sparkles, Sun } from 'lucide-react'
import { apiRequest, useAuth } from './auth'
import { SiteFooter, SiteHeader } from './Layout'
import { useTheme } from './theme'

export function AuthScreen({adminOnly=false}:{adminOnly?:boolean}) {
  const { user, login, register, logout } = useAuth()
  const { dark, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const mode = adminOnly ? 'login' : location.pathname.slice(1)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [accountRole, setAccountRole] = useState<'learner' | 'organizer'>(() => searchParams.get('role') === 'organizer' ? 'organizer' : 'learner')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  if (adminOnly && user?.role === 'admin' && !busy) {
    return <Navigate to="/admin/dashboard" replace />
  }
  if (user && !adminOnly && (mode === 'login' || mode === 'signup')) {
    return <Navigate to={user.role === 'organizer' ? '/organizer' : user.role === 'admin' ? '/admin/dashboard' : '/profile'} replace />
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (mode === 'signup' && password !== confirmation) { setError('Passwords do not match.'); return }
    setBusy(true)
    try {
      if (mode === 'login') {
        await login(email, password)
        const signedInUser = await apiRequest('/api/auth/me')
        if (adminOnly && signedInUser.user.role !== 'admin') {
          await logout()
          setError('This account does not have administrator access.')
          return
        }
        if (adminOnly) {
          navigate('/admin/dashboard', { replace: true })
          return
        }
        const destination = (location.state as { from?: string } | null)?.from || '/profile'
        navigate(destination === '/profile' ? (signedInUser.user.role === 'organizer' ? '/organizer' : signedInUser.user.role === 'admin' ? '/admin/dashboard' : '/profile') : destination, { replace: true })
      } else if (mode === 'signup') {
        await register(name, email, password, accountRole)
        navigate(accountRole === 'organizer' ? '/organizer' : '/profile', { replace: true })
      } else if (mode === 'forgot-password') {
        const result = await apiRequest('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
        setMessage(result.message)
      } else {
        const token = searchParams.get('token') || ''
        await apiRequest('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) })
        setMessage('Password updated. You can now sign in.')
        navigate('/login', { replace: true })
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to complete the request.')
    } finally { setBusy(false) }
  }

  const title = adminOnly ? 'Admin sign in' : mode === 'signup' ? 'Create your account' : mode === 'forgot-password' ? 'Reset your password' : mode === 'reset-password' ? 'Choose a new password' : 'Welcome back'
  const description = adminOnly
    ? 'Sign in with an administrator account to manage onlineworkshop.in.'
    : mode === 'signup'
    ? 'Save workshops as a learner or submit online workshops as an organiser.'
    : mode === 'forgot-password'
      ? 'We’ll send a one-time reset link if email delivery is configured.'
      : mode === 'reset-password'
        ? 'Use a new password you have not used before.'
        : 'Sign in to your onlineworkshop.in account.'

  return (
    <main className="auth-page">
      <div className="auth-topbar">
        <Link className="auth-back" to="/"><ArrowLeft size={16} /> Back to discovery</Link>
        <button type="button" className="icon-btn theme-toggle" aria-label="Toggle theme" onClick={toggleTheme}>
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
      <section className="auth-card">
        <Link to="/" className="brand auth-brand"><span className="brand-mark"><Sparkles size={17} /></span><span className="brand-text">onlineworkshop<span className="brand-tld">.in</span></span></Link>
        <div className="auth-icon"><LockKeyhole size={20} /></div>
        <h1>{title}</h1>
        <p>{description}</p>
        <form onSubmit={submit} className="auth-form">
          {mode === 'signup' && (
            <>
              <label>Full name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={80} placeholder="Ada Lovelace" required /></label>
              <div className="role-picker" role="radiogroup" aria-label="Account role">
                <button type="button" className={`role-option ${accountRole === 'learner' ? 'is-selected' : ''}`} onClick={() => setAccountRole('learner')}>
                  <GraduationCap size={18} />
                  <div><strong>Learner</strong><span>Discover, save, and track workshops</span></div>
                </button>
                <button type="button" className={`role-option ${accountRole === 'organizer' ? 'is-selected' : ''}`} onClick={() => setAccountRole('organizer')}>
                  <CalendarDays size={18} />
                  <div><strong>Organiser</strong><span>Submit online workshops for review</span></div>
                </button>
              </div>
            </>
          )}
          {mode !== 'reset-password' && <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} placeholder="you@example.com" required /></label>}
          {(mode === 'login' || mode === 'signup' || mode === 'reset-password') && <label>Password<input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={72} placeholder="At least 8 characters" required /></label>}
          {mode === 'signup' && <label>Confirm password<input type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={8} maxLength={72} placeholder="Re-enter password" required /></label>}
          {error && <div className="form-message form-error" role="alert">{error}</div>}
          {message && <div className="form-message form-success" role="status">{message}</div>}
          <button className="auth-submit" disabled={busy}>
            {busy ? <LoaderCircle className="spin" size={16} /> : null}
            {busy ? 'Please wait' : mode === 'signup' ? 'Create account' : mode === 'forgot-password' ? 'Send reset link' : mode === 'reset-password' ? 'Update password' : 'Sign in'}
            {!busy && <ArrowRight size={15} />}
          </button>
        </form>
        <div className="auth-links">
          {mode === 'login' && <><Link to="/forgot-password">Forgot password?</Link>{!adminOnly&&<span>New here? <Link to="/signup">Create an account</Link></span>}</>}
          {mode === 'signup' && <span>Already have an account? <Link to="/login">Sign in</Link></span>}
          {(mode === 'forgot-password' || mode === 'reset-password') && <Link to="/login">Back to sign in</Link>}
        </div>
        <div className="auth-security">Passwords are hashed with bcrypt. Sessions use an HttpOnly cookie.</div>
      </section>
    </main>
  )
}

export function ProfileScreen() {
  const { user, logout, refresh } = useAuth()
  const navigate = useNavigate()
  const [emailEnabled, setEmailEnabled] = useState(false)
  const [inAppEnabled, setInAppEnabled] = useState(true)
  const [country, setCountry] = useState('')
  const [timeZone, setTimeZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [categories, setCategories] = useState<string[]>([])
  const [categoryOptions, setCategoryOptions] = useState<Array<{ name: string }>>([])
  const [savedWorkshops, setSavedWorkshops] = useState<Array<{ _id: string; title: string; startAt: string; category: string }>>([])
  const [registrations, setRegistrations] = useState<Array<{ _id: string; status: string; event?: { _id: string; title: string; startAt: string; organizerCountry: string } }>>([])
  const [notifications, setNotifications] = useState<Array<{ _id: string; title: string; message: string; createdAt: string; readAt?: string }>>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function loadProfile() {
    try {
      const [body, registrationData, notificationData, categoryData, savedData] = await Promise.all([
        apiRequest('/api/users/me'),
        apiRequest('/api/users/me/registrations'),
        apiRequest('/api/users/me/notifications'),
        apiRequest('/api/categories'),
        apiRequest('/api/users/me/saved'),
      ])
      setEmailEnabled(body.preferences?.emailEnabled ?? false)
      setInAppEnabled(body.preferences?.inAppEnabled ?? true)
      setCountry(body.preferences?.country ?? '')
      setTimeZone(body.preferences?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
      setCategories(body.preferences?.categories ?? [])
      setRegistrations(registrationData.registrations)
      setNotifications(notificationData.notifications)
      setCategoryOptions(categoryData.categories)
      setSavedWorkshops(savedData.events)
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not load preferences.') }
  }

  useEffect(() => { void loadProfile() }, [])

  async function savePreferences(event: FormEvent) {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await apiRequest('/api/users/me/preferences', { method: 'PATCH', body: JSON.stringify({ emailEnabled, inAppEnabled, country, timeZone, categories }) })
      setMessage('Preferences saved.')
      await refresh()
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not save preferences.') }
  }

  async function signOut() {
    await logout()
    navigate('/', { replace: true })
  }

  const upcomingRegistrations = registrations.filter((item) => item.event && new Date(item.event.startAt) >= new Date())
  const completedRegistrations = registrations.filter((item) => item.event && new Date(item.event.startAt) < new Date())

  return (
    <main className="account-page">
      <SiteHeader />
      <section className="account-card">
        <div className="account-heading">
          <div className="profile-avatar">{user?.name.slice(0, 1).toUpperCase()}</div>
          <div>
            <h1>Your profile</h1>
            <p>{user?.name} · {user?.email} · <span className="role-pill">{user?.role}</span></p>
          </div>
        </div>
        <form className="preferences-form" onSubmit={savePreferences}>
          <div className="submission-two-fields">
            <label>Home country<input value={country} onChange={(event) => setCountry(event.target.value)} maxLength={100} placeholder="Optional; discovery remains worldwide" /></label>
            <label>Preferred time zone<input value={timeZone} onChange={(event) => setTimeZone(event.target.value)} maxLength={100} required /></label>
          </div>
          <fieldset className="profile-categories"><legend>Workshop interests</legend>
            {categoryOptions.map((item) => (
              <label key={item.name} className="preference-check">
                <input type="checkbox" checked={categories.includes(item.name)} onChange={(event) => setCategories((current) => event.target.checked ? [...new Set([...current, item.name])] : current.filter((value) => value !== item.name))} />
                {item.name}
              </label>
            ))}
          </fieldset>
          <div className="submission-checks">
            <label className="preference-check"><input type="checkbox" checked={inAppEnabled} onChange={(event) => setInAppEnabled(event.target.checked)} />In-app notifications</label>
            <label className="preference-check"><input type="checkbox" checked={emailEnabled} onChange={(event) => setEmailEnabled(event.target.checked)} />Email notifications (requires SMTP)</label>
          </div>
          {error && <div className="form-message form-error">{error}</div>}
          {message && <div className="form-message form-success">{message}</div>}
          <button className="auth-submit">Save preferences <ArrowRight size={15} /></button>
        </form>

        <section className="profile-section">
          <h2>Saved workshops ({savedWorkshops.length})</h2>
          {savedWorkshops.length === 0 ? <p className="muted-copy">Save workshops from Explore and they’ll appear here.</p> : (
            <div className="profile-list">{savedWorkshops.map((item) => <div key={item._id}><strong><Link to={`/events/${item._id}`}>{item.title}</Link></strong><span>{item.category} · {new Date(item.startAt).toLocaleString()}</span></div>)}</div>
          )}
        </section>

        <section className="profile-section">
          <h2>Upcoming workshops ({upcomingRegistrations.length})</h2>
          {upcomingRegistrations.length === 0 ? <p className="muted-copy">Confirm registration on an organiser’s page and track it here.</p> : (
            <div className="profile-list">{upcomingRegistrations.map((item) => <div key={item._id}><strong>{item.event ? <Link to={`/events/${item.event._id}`}>{item.event.title}</Link> : 'Workshop unavailable'}</strong><span>{item.status.replaceAll('_', ' ')} · {new Date(item.event!.startAt).toLocaleString()}</span></div>)}</div>
          )}
        </section>

        <section className="profile-section">
          <h2>Learning history ({completedRegistrations.length})</h2>
          {completedRegistrations.length === 0 ? <p className="muted-copy">Completed workshop history will appear here after your sessions.</p> : (
            <div className="profile-list">{completedRegistrations.map((item) => <div key={item._id}><strong>{item.event?.title || 'Workshop no longer available'}</strong><span>Attended · {new Date(item.event!.startAt).toLocaleDateString()}</span></div>)}</div>
          )}
        </section>

        <section className="profile-section">
          <h2>Notifications ({notifications.length})</h2>
          {notifications.length === 0 ? <p className="muted-copy">No notifications yet.</p> : (
            <div className="profile-list">{notifications.slice(0, 10).map((item) => <div key={item._id}><strong>{item.title}</strong><span>{item.message} · {new Date(item.createdAt).toLocaleString()}</span></div>)}</div>
          )}
        </section>

        {user?.role === 'admin' && <div className="account-actions"><div className="account-action-links"><Link to="/admin">Admin console</Link><Link to="/admin/users">User management</Link><Link to="/admin/categories">Categories</Link></div><button onClick={signOut}>Sign out</button></div>}
        {user?.role === 'organizer' && <div className="account-actions"><Link to="/organizer">Organiser dashboard</Link><button onClick={signOut}>Sign out</button></div>}
        {(user?.role === 'learner' || user?.role === 'user') && <div className="account-actions"><button onClick={signOut}>Sign out</button></div>}
        <Link className="inline-back" to="/explore"><ArrowLeft size={14} /> Back to workshops</Link>
      </section>
      <SiteFooter />
    </main>
  )
}
