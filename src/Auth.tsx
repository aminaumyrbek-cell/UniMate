import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, ApiError, type User } from './api'

export function AuthLayout({ children }: { children: ReactNode }) {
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
  const [mode, setMode] = useState<'login' | 'register' | 'verify'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [domains, setDomains] = useState<string[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  useEffect(() => {
    api<{ allowedDomains: string[] }>('/auth/config')
      .then(result => setDomains(result.allowedDomains))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!cooldown) return
    const timer = window.setTimeout(() => setCooldown(cooldown - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  function changeMode(next: 'login' | 'register') {
    setMode(next)
    setPassword('')
    setCode('')
    setError('')
  }

  async function requestCode() {
    const result = await api<{ challengeId: string }>('/auth/register', 'POST', { email })
    setEmail(email.trim().toLowerCase())
    setChallengeId(result.challengeId)
    setCode('')
    setCooldown(60)
    setMode('verify')
  }

  async function perform(action: () => Promise<void>, sendingCode = false) {
    setPending(true)
    setError('')
    try {
      await action()
    } catch (problem) {
      if (sendingCode && problem instanceof ApiError && problem.retryAfter) {
        setCooldown(problem.retryAfter)
      }
      setError(problem instanceof Error ? problem.message : 'Please try again.')
    } finally {
      setPending(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await perform(async () => {
      if (mode === 'register') return requestCode()
      const result = mode === 'login'
        ? await api<{ user: User }>('/auth/login', 'POST', { email, password })
        : await api<{ user: User }>('/auth/verify', 'POST', { challengeId, name, code, password })
      onSignIn(result.user)
    }, mode === 'register')
  }

  return (
    <AuthLayout>
      <h1>{mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create an account' : 'Verify your email'}</h1>
      {mode === 'register' && (
        <p>{domains.length > 0 && !domains.includes('*')
          ? `Use an email address ending in ${domains.map(domain => `@${domain}`).join(' or ')}.`
          : 'Enter your email to receive a verification code.'}</p>
      )}
      {mode === 'verify' && (
        <p>If registration is available for <strong>{email}</strong>, you’ll receive a six-digit code. Check your spam folder if it hasn’t arrived.</p>
      )}
      <form className="account-form" onSubmit={submit}>
        {mode !== 'verify' && (
          <label>Email
            <input type="email" autoComplete="username" value={email} maxLength={254}
              onChange={event => setEmail(event.target.value)} required />
          </label>
        )}
        {mode === 'verify' && (
          <>
            <label>Verification code
              <input type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus
                pattern="[0-9]{6}" maxLength={6} value={code}
                onChange={event => setCode(event.target.value.replace(/\D/g, ''))} required />
            </label>
            <label>Full name
              <input autoComplete="name" minLength={2} maxLength={80} value={name}
                onChange={event => setName(event.target.value)} required />
            </label>
          </>
        )}
        {mode !== 'register' && (
          <label>Password
            <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'verify' ? 12 : undefined} maxLength={512}
              value={password} onChange={event => setPassword(event.target.value)} required />
            {mode === 'verify' && <small>Use at least 12 characters.</small>}
          </label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={pending}>
          {pending ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Send verification code' : 'Verify and create account'}
        </button>
      </form>
      <div className="auth-actions">
        {mode === 'verify' && (
          <>
            <button className="quiet-button" disabled={pending || cooldown > 0} onClick={() => void perform(requestCode, true)}>
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
            </button>
            <button className="quiet-button" disabled={pending} onClick={() => changeMode('register')}>Change email</button>
          </>
        )}
        <button className="quiet-button" disabled={pending} onClick={() => changeMode(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'Create an account' : 'Back to sign in'}
        </button>
      </div>
    </AuthLayout>
  )
}
