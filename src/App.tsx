import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  Home, Compass, Users, MessageCircle, MapPin, Plus, Heart, Bookmark,
  GraduationCap, CalendarDays, Sparkles, Menu, ChevronRight, LogOut
} from 'lucide-react'
import Auth, { AuthLayout } from './Auth'
import { api, ApiError, type Post, type User } from './api'

const navItems = [
  { label: 'Home', icon: Home },
  { label: 'Discover', icon: Compass },
  { label: 'Friends', icon: Users },
  { label: 'Messages', icon: MessageCircle },
  { label: 'Places', icon: MapPin },
]

function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join('').toUpperCase()
  return <div className={`avatar ${small ? 'avatar-small' : ''}`} aria-hidden="true">{initials}</div>
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadSession = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api<{ user: User }>('/me')
      setUser(result.user)
    } catch (problem) {
      if (!(problem instanceof ApiError) || problem.status !== 401) {
        setError(problem instanceof Error ? problem.message : 'Please try again.')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void loadSession() }, [loadSession])

  if (loading) return <AuthLayout><p role="status">Loading UniMate…</p></AuthLayout>
  if (error) return (
    <AuthLayout>
      <p className="form-error" role="alert">{error}</p>
      <button className="primary-button" onClick={() => void loadSession()}>Try again</button>
    </AuthLayout>
  )
  if (!user) return <Auth onSignIn={setUser} />
  return <Dashboard key={user.id} user={user} onUserChange={setUser} />
}

function Dashboard({ user, onUserChange }: { user: User; onUserChange: (user: User | null) => void }) {
  const [active, setActive] = useState('Home')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [logoutPending, setLogoutPending] = useState(false)
  const [error, setError] = useState('')

  const handleError = useCallback((problem: unknown) => {
    if (problem instanceof ApiError && problem.status === 401) {
      onUserChange(null)
    } else {
      setError(problem instanceof Error ? problem.message : 'Please try again.')
    }
  }, [onUserChange])

  function navigate(label: string) {
    setActive(label)
    setMobileOpen(false)
    setError('')
  }

  async function logout() {
    setLogoutPending(true)
    setError('')
    try {
      await api('/auth/logout', 'POST')
      onUserChange(null)
    } catch (problem) {
      handleError(problem)
      setLogoutPending(false)
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
        <a className="brand" href="#" onClick={() => navigate('Home')}>
          <span className="brand-mark">U</span>
          <span className="brand-name">UniMate<span>.</span><small>IITU COMMUNITY</small></span>
        </a>
        <div className="sidebar-label">MENU</div>
        <nav className="main-nav" aria-label="Main menu">
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-link ${active === label ? 'active' : ''}`} onClick={() => navigate(label)}>
              <Icon size={19} strokeWidth={1.8} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-divider" />
        <div className="sidebar-label">YOUR SPACE</div>
        <button className="nav-link" onClick={() => navigate('Saved posts')}><Bookmark size={19} /><span>Saved posts</span></button>
        <button className="nav-link" onClick={() => navigate('Events')}><CalendarDays size={19} /><span>Events</span></button>
        <div className="sidebar-bottom">
          <div className="campus-card">
            <div className="campus-icon"><GraduationCap size={20} /></div>
            <strong>One campus.<br />Many connections.</strong>
            <span>Your IITU community starts here.</span>
          </div>
          <button className="profile-mini" onClick={() => navigate('Profile')}>
            <Avatar name={user.name} small />
            <span><strong>{user.name}</strong><small>Your profile</small></span>
            <ChevronRight size={16} />
          </button>
        </div>
      </aside>

      {mobileOpen && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileOpen(true)}><Menu size={22} /></button>
          <div className="breadcrumb">IITU Community <span>/</span> <strong>{active}</strong></div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Sign out" title="Sign out" disabled={logoutPending} onClick={() => void logout()}><LogOut size={19} /></button>
            <button className="avatar-button" aria-label="Open profile" onClick={() => navigate('Profile')}><Avatar name={user.name} small /></button>
          </div>
        </header>

        <div className="page-content">
          {error && <p className="form-error" role="alert">{error}</p>}
          {active === 'Home' && <Feed user={user} onError={handleError} clearError={() => setError('')} />}
          {active === 'Profile' && <Profile user={user} onSave={onUserChange} onError={handleError} clearError={() => setError('')} />}
          {active === 'Places' && <Places />}
          {active !== 'Home' && active !== 'Profile' && active !== 'Places' && (
            <section className="side-card workspace-card">
              <h1>{active}</h1>
              <p>This section is in development.</p>
              <button className="quiet-button" onClick={() => navigate('Home')}>Back to campus feed</button>
            </section>
          )}
          <footer className="page-footer"><span>© 2026 UniMate · Made for IITU students</span></footer>
        </div>
      </main>
    </div>
  )
}

function Profile({ user, onSave, onError, clearError }: {
  user: User
  onSave: (user: User) => void
  onError: (problem: unknown) => void
  clearError: () => void
}) {
  const [name, setName] = useState(user.name)
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaved(false)
    clearError()
    setPending(true)
    try {
      const result = await api<{ user: User }>('/me', 'PATCH', { name })
      setName(result.user.name)
      onSave(result.user)
      setSaved(true)
    } catch (problem) {
      onError(problem)
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="side-card workspace-card">
      <h1>Your profile</h1>
      <form className="account-form" onSubmit={save}>
        <label>Verified email<input type="email" value={user.email} readOnly /></label>
        <label>Full name
          <input autoComplete="name" minLength={2} maxLength={80} value={name}
            onChange={event => { setName(event.target.value); setSaved(false) }} required />
        </label>
        <button className="primary-button" disabled={pending || name.trim() === user.name}>{pending ? 'Saving…' : 'Save profile'}</button>
        {saved && <p role="status">Profile saved.</p>}
      </form>
    </section>
  )
}

function Feed({ user, onError, clearError }: {
  user: User
  onError: (problem: unknown) => void
  clearError: () => void
}) {
  const [posts, setPosts] = useState<Post[]>([])
  const [memberCount, setMemberCount] = useState<number | null>(null)
  const [feedState, setFeedState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [body, setBody] = useState('')
  const [posting, setPosting] = useState(false)
  const [liking, setLiking] = useState<number[]>([])

  const loadFeed = useCallback(async () => {
    setFeedState('loading')
    try {
      const result = await api<{ posts: Post[]; memberCount: number }>('/feed')
      setPosts(result.posts)
      setMemberCount(result.memberCount)
      setFeedState('ready')
    } catch (problem) {
      onError(problem)
      setFeedState('error')
    }
  }, [onError])

  useEffect(() => { void loadFeed() }, [loadFeed])

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPosting(true)
    clearError()
    try {
      const { post } = await api<{ post: Post }>('/posts', 'POST', { body })
      setPosts(current => [post, ...current].slice(0, 50))
      setBody('')
    } catch (problem) {
      onError(problem)
    } finally {
      setPosting(false)
    }
  }

  async function toggleLike(post: Post) {
    setLiking(current => [...current, post.id])
    clearError()
    try {
      const result = await api<{ post: Post }>(`/posts/${post.id}/like`, 'PUT', { liked: !post.liked })
      setPosts(current => current.map(item => item.id === post.id ? result.post : item))
    } catch (problem) {
      onError(problem)
    } finally {
      setLiking(current => current.filter(id => id !== post.id))
    }
  }

  return (
    <>
      <section className="welcome-row">
        <div>
          <div className="eyebrow"><Sparkles size={14} /> YOUR CAMPUS COMMUNITY</div>
          <h1>Hi, {user.name.split(/\s+/)[0]}<span>.</span><br />Let’s connect.</h1>
          <p>Meet your people, share ideas, and make campus life better.</p>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
          <div className="art-circle"><Users size={43} strokeWidth={1.3} /></div>
          <span className="art-spark spark-one">✦</span><span className="art-spark spark-two">✳</span>
          <span className="art-pill">IITU · ALMATY</span>
        </div>
      </section>

      <div className="content-grid">
        <section className="feed-column">
          <div className="section-heading">
            <div><h2>Your campus feed</h2><p>See what’s happening around IITU</p></div>
          </div>
          <form className="composer" onSubmit={publish}>
            <Avatar name={user.name} />
            <textarea className="composer-input" aria-label="Post text" placeholder="Share something with your community..."
              value={body} onChange={event => setBody(event.target.value)} maxLength={2000} required />
            <button className="composer-add" aria-label="Publish post" disabled={!body.trim() || posting || feedState !== 'ready'}><Plus size={19} /></button>
          </form>
          {feedState === 'loading' && <p role="status">Loading campus feed…</p>}
          {feedState === 'error' && <button className="quiet-button" onClick={() => { clearError(); void loadFeed() }}>Reload feed</button>}
          {feedState === 'ready' && posts.length === 0 && <p className="side-card">There are no posts yet. Start the conversation.</p>}
          {posts.map(post => (
            <article className="post-card" key={post.id}>
              <div className="post-header">
                <Avatar name={post.author} />
                <div className="post-author">
                  <strong>{post.author}</strong>
                  <time dateTime={new Date(post.createdAt).toISOString()}>{new Date(post.createdAt).toLocaleString()}</time>
                </div>
              </div>
              <p className="post-text">{post.body}</p>
              <div className="post-footer">
                <button className={post.liked ? 'liked' : ''} aria-pressed={post.liked} aria-label={`Like post, ${post.likes} likes`}
                  disabled={liking.includes(post.id)} onClick={() => void toggleLike(post)}>
                  <Heart size={17} fill={post.liked ? 'currentColor' : 'none'} />{post.likes}
                </button>
              </div>
            </article>
          ))}
        </section>
        <aside className="right-column">
          {memberCount !== null && (
            <div className="stat-card">
              <span className="stat-icon burgundy"><Users size={18} /></span>
              <div><strong>{memberCount.toLocaleString()}</strong><small>Verified members</small></div>
            </div>
          )}
        </aside>
      </div>
    </>
  )
}


type CampusPlace = {
  name: string
  category: string
  address: string
  description: string
  detail: string
  mapUrl: string
}

const campusPlaces: CampusPlace[] = [
  {
    name: 'Qaganat',
    category: 'Столовая · домашняя еда',
    address: 'ул. Манаса, 3А, Алматы',
    description: 'Формат столовой с готовыми блюдами и выпечкой. Подходит для быстрого обеда между парами.',
    detail: 'По опубликованной карточке заведения работает круглосуточно; часы лучше перепроверить перед визитом.',
    mapUrl: 'https://yandex.com/maps/?text=Qaganat%20Manas%203a%20Almaty',
  },
  {
    name: 'Столовая на Манаса, 57',
    category: 'Столовая · кафе',
    address: 'ул. Манаса, 57, цокольный этаж, Алматы',
    description: 'Небольшая столовая рядом с университетским районом. В отзывах отмечают большие порции и доступную еду.',
    detail: 'Перед посещением проверь актуальные часы и меню.',
    mapUrl: 'https://yandex.com/maps/?text=Столовая%20Манаса%2057%20Алматы',
  },
  {
    name: 'BookCafe',
    category: 'Кофе · быстрый перекус',
    address: 'IITU, ул. Манаса, 34/1, 1 этаж, Алматы',
    description: 'Кофе с собой прямо в здании университета — удобно, если между занятиями мало времени.',
    detail: 'Это кофейная точка, а не полноценная столовая.',
    mapUrl: 'https://yandex.com/maps/?text=BookCafe%20IITU%20Almaty',
  },
]

function Places() {
  return (
    <section className="workspace-card">
      <div className="eyebrow"><MapPin size={14} /> NEAR IITU · ALMATY</div>
      <h1>Places near campus</h1>
      <p>Места, где можно перекусить или пообедать рядом с IITU. Информация для студенческого демо-каталога.</p>
      <div className="places-grid">
        {campusPlaces.map(place => (
          <article className="side-card place-card" key={place.name}>
            <div className="place-card-top"><span className="place-pin"><MapPin size={20} /></span><span className="place-category">{place.category}</span></div>
            <h2>{place.name}</h2>
            <p>{place.description}</p>
            <div className="place-address">{place.address}</div>
            <small>{place.detail}</small>
            <a className="quiet-button place-map-link" href={place.mapUrl} target="_blank" rel="noreferrer">Open in map <ChevronRight size={15} /></a>
          </article>
        ))}
      </div>
      <p className="places-note">Это начальный список для демонстрации. Цены, меню и часы работы могут меняться; перед визитом проверяй их на карте или у заведения.</p>
    </section>
  )
}
