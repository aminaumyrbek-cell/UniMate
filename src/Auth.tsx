import { useState, type FormEvent } from 'react'
import { api, type User } from './api'

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="brand auth-brand">
          <span className="brand-mark" aria-hidden="true">U</span>
          <span className="brand-name">UniMate<span>.</span><small>IITU COMMUNITY</small></span>
        </div>
        {children}
      </section>
    </main>
  )
}

export default function Auth({ onSignIn }: { onSignIn: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('register')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError('')
    try {
      const result = mode === 'register'
        ? await api<{ user: User }>('/auth/register', 'POST', { email, name })
        : await api<{ user: User }>('/auth/login', 'POST', { email })
      onSignIn(result.user)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Please try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthLayout>
      <div className="eyebrow">YOUR CAMPUS COMMUNITY</div>
      <h1>{mode === 'register' ? 'Join UniMate' : 'Welcome back'}</h1>
      <p>Meet students, share ideas, and discover affordable places around IITU.</p>
      <div className="demo-notice">Demo version: your profile and posts are saved in this browser only. No real email or password is required.</div>
      <form className="account-form" onSubmit={submit}>
        {mode === 'register' && (
          <label>Full name
            <input autoComplete="name" minLength={2} maxLength={80} value={name}
              onChange={event => setName(event.target.value)} required />
          </label>
        )}
        <label>Email
          <input type="email" autoComplete="email" value={email} maxLength={254}
            onChange={event => setEmail(event.target.value)} required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={pending}>
          {pending ? 'Please wait…' : mode === 'register' ? 'Create demo profile' : 'Continue'}
        </button>
      </form>
      <div className="auth-actions">
        <button className="quiet-button" disabled={pending} onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setError('') }}>
          {mode === 'register' ? 'I already have a profile' : 'Create a new profile'}
        </button>
      </div>
    </AuthLayout>
  )
}
