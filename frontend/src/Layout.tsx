import { useState, type ReactNode } from 'react'
import {
  ArrowRight, Bookmark, CalendarDays, LayoutDashboard, LogOut, Menu, Moon,
  Shield, Sparkles, Sun, User, X,
} from 'lucide-react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './auth'
import { useTheme } from './theme'

type SiteHeaderProps = {
  savedCount?: number
  savedOnly?: boolean
  onToggleSavedOnly?: () => void
  maxWidth?: 'wide' | 'standard'
}

export function SiteHeader({ savedCount, savedOnly, onToggleSavedOnly }: SiteHeaderProps) {
  const { user, logout } = useAuth()
  const { dark, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)

  async function handleLogout() {
    await logout()
    setMobileOpen(false)
    navigate('/')
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="brand" to="/" aria-label="onlineworkshop.in home" onClick={() => setMobileOpen(false)}>
          <span className="brand-mark"><Sparkles size={17} /></span>
          <span className="brand-text">onlineworkshop<span className="brand-tld">.in</span></span>
        </Link>

        <nav className="nav-links" aria-label="Main navigation">
          <NavLink to="/explore" className={({ isActive }) => (isActive ? 'is-active' : '')}>Explore Events</NavLink>
          <NavLink to="/categories" className={({ isActive }) => (isActive ? 'is-active' : '')}>Categories</NavLink>
          <NavLink to="/about" className={({ isActive }) => (isActive ? 'is-active' : '')}>About</NavLink>
          <NavLink to="/admin/login" className={({ isActive }) => (isActive||location.pathname.startsWith('/admin') ? 'is-active' : '')}>Admin Panel</NavLink>
        </nav>

        <div className="nav-actions">
          <button
            type="button"
            className="icon-btn theme-toggle"
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
            onClick={toggleTheme}
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          {typeof savedCount === 'number' && onToggleSavedOnly ? (
            <button
              type="button"
              className={`saved-nav ${savedOnly ? 'selected' : ''}`}
              onClick={() => {
                onToggleSavedOnly()
                document.getElementById('events')?.scrollIntoView({ behavior: 'smooth' })
              }}
            >
              <Bookmark size={14} fill={savedOnly ? 'currentColor' : 'none'} />
              <span>{savedOnly ? 'All events' : 'Saved'}</span>
              <span className="saved-pill-count">{savedCount}</span>
            </button>
          ) : null}

          {user?.role === 'organizer' && (
            <Link className="nav-submit" to="/organizer">
              <CalendarDays size={14} />
              <span>Organiser</span>
            </Link>
          )}
          {user ? (
            <div className="nav-user-group">
              <Link className="account-chip" to="/profile">
                <span className="account-chip-avatar">{user.name.slice(0, 1).toUpperCase()}</span>
                <span className="account-chip-name">{user.name}</span>
              </Link>
              <button type="button" className="sign-out-btn" onClick={() => void handleLogout()} title="Sign out">
                <LogOut size={15} />
                <span className="sr-only-mobile">Sign out</span>
              </button>
            </div>
          ) : (
            <div className="nav-auth-group">
              <Link className="account-link" to="/login">Sign in</Link>
              <Link className="nav-cta" to="/signup">
                <span>Join free</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          )}

          <button
            type="button"
            className="icon-btn mobile-menu-btn"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="mobile-drawer" role="dialog" aria-label="Mobile menu">
          <nav className="mobile-drawer-links">
            <Link to="/explore" onClick={() => setMobileOpen(false)}>Explore Events</Link>
            <Link to="/categories" onClick={() => setMobileOpen(false)}>Categories</Link>
            <Link to="/about" onClick={() => setMobileOpen(false)}>About</Link>
            <Link to="/admin/login" onClick={() => setMobileOpen(false)}>
              <Shield size={15} /> Admin Panel
            </Link>
            {typeof savedCount === 'number' && onToggleSavedOnly && (
              <button
                type="button"
                className="mobile-drawer-btn"
                onClick={() => {
                  onToggleSavedOnly()
                  setMobileOpen(false)
                  document.getElementById('events')?.scrollIntoView({ behavior: 'smooth' })
                }}
              >
                <Bookmark size={15} />
                {savedOnly ? `Show all events (${savedCount} saved)` : `Saved workshops (${savedCount})`}
              </button>
            )}
            {user?.role === 'organizer' && (
              <Link to="/organizer" onClick={() => setMobileOpen(false)}>
                <LayoutDashboard size={15} /> Organiser dashboard
              </Link>
            )}
            {user ? (
              <>
                <Link to="/profile" onClick={() => setMobileOpen(false)}>
                  <User size={15} /> Profile ({user.name})
                </Link>
                <button type="button" className="mobile-drawer-btn danger" onClick={() => void handleLogout()}>
                  <LogOut size={15} /> Sign out
                </button>
              </>
            ) : (
              <div className="mobile-drawer-auth">
                <Link className="details-btn" to="/login" onClick={() => setMobileOpen(false)}>Sign in</Link>
                <Link className="nav-cta" to="/signup" onClick={() => setMobileOpen(false)}>Join free <ArrowRight size={14} /></Link>
              </div>
            )}
          </nav>
        </div>
      )}
    </header>
  )
}

export function AdminSubnav({ children }: { children?: ReactNode }) {
  return (
    <div className="admin-subnav-wrap">
      <nav className="admin-subnav" aria-label="Admin sections">
        <NavLink to="/admin/dashboard" end className={({ isActive }) => (isActive ? 'is-active' : '')}>Workshops</NavLink>
        <NavLink to="/admin/users" className={({ isActive }) => (isActive ? 'is-active' : '')}>Users</NavLink>
        <NavLink to="/admin/categories" className={({ isActive }) => (isActive ? 'is-active' : '')}>Categories</NavLink>
        <NavLink to="/admin/sources" className={({ isActive }) => (isActive ? 'is-active' : '')}>Sources &amp; Review</NavLink>
      </nav>
      {children}
    </div>
  )
}

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div className="footer-brand-col">
          <Link className="brand" to="/">
            <span className="brand-mark"><Sparkles size={15} /></span>
            <span className="brand-text">onlineworkshop<span className="brand-tld">.in</span></span>
          </Link>
          <p>Your Free Hour, Well Spent. Verified online workshops, webinars, and technical talks.</p>
        </div>
        <div className="footer-links">
          <Link to="/explore">Explore Workshops</Link>
          <Link to="/categories">Categories</Link>
          <Link to="/about">About</Link>
          <Link to="/signup?role=organizer">For Organisers</Link>
        </div>
      </div>
    </footer>
  )
}
