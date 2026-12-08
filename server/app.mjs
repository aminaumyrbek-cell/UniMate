import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import express from 'express'
import { openDatabase, transaction } from './database.mjs'

const deriveKey = promisify(scrypt)
const minute = 60_000
const sessionLifetime = 30 * 24 * 60 * minute
const cookieName = 'unimate_session'
const maxAttempts = 5
const passwordOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }

function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

function matchesHex(first, second) {
  return timingSafeEqual(Buffer.from(first, 'hex'), Buffer.from(second, 'hex'))
}

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const derived = await deriveKey(password, salt, 64, passwordOptions)
  return `${salt}:${derived.toString('hex')}`
}

const dummyHash = '00000000000000000000000000000000:' + '0'.repeat(128)

function getToken(req) {
  return req.headers.cookie?.split(/;\s*/).find(cookie => cookie.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1).match(/^[a-f0-9]{64}$/)?.[0]
}

function normalizeEmail(value) {
  if (typeof value !== 'string') return ''
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ? email : ''
}

function readName(value) {
  const name = typeof value === 'string' ? value.trim() : ''
  return name.length >= 2 && name.length <= 80 && !/[\p{Cc}]/u.test(name) ? name : ''
}

function validPassword(value) {
  return typeof value === 'string' && [...value].length >= 12 && Buffer.byteLength(value) <= 512
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email }
}

export function createApp({
  databasePath, allowedDomains = ['iitu.edu.kz'], sendCode, secret,
  production = false, trustProxyHops = 0, distPath,
}) {
  const db = openDatabase(databasePath)
  const app = express()
  app.disable('x-powered-by')
  if (trustProxyHops) app.set('trust proxy', trustProxyHops)

  const cookies = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' }
  const signCode = (id, code) => createHmac('sha256', secret).update(`${id}:${code}`).digest('hex')
  const getUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?')
  const getUserByToken = db.prepare(`
    SELECT users.id, users.email, users.name FROM users
    JOIN sessions ON sessions.user_id = users.id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `)
  const getChallenge = db.prepare('SELECT * FROM verification_codes WHERE id = ?')
  const removeSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?')
  const removeChallenge = db.prepare('DELETE FROM verification_codes WHERE id = ?')
  const removeEmailChallenges = db.prepare('DELETE FROM verification_codes WHERE email = ?')
  const incrementLimit = db.prepare(`
    INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN expires_at <= ? THEN 1 ELSE count + 1 END,
      expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
    RETURNING count, expires_at
  `)

  const cleanup = setInterval(() => {
    const now = Date.now()
    for (const table of ['verification_codes', 'sessions', 'rate_limits']) {
      db.prepare(`DELETE FROM ${table} WHERE expires_at <= ?`).run(now)
    }
  }, 15 * minute)
  cleanup.unref()

  function limit(res, key, max, duration) {
    const now = Date.now()
    const result = incrementLimit.get(digest(key), now + duration, now, now)
    if (result.count <= max) return true
    res.set('Retry-After', String(Math.ceil((result.expires_at - now) / 1000)))
      .status(429).json({ error: 'Too many attempts. Please try again later.' })
    return false
  }

  function createSession(req, userId) {
    const previous = getToken(req)
    const token = randomBytes(32).toString('hex')
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), userId, Date.now() + sessionLifetime)
    if (previous) removeSession.run(digest(previous))
    return token
  }

  function requireUser(req, res, next) {
    const token = getToken(req)
    const user = token && getUserByToken.get(digest(token), Date.now())
    if (!user) return res.status(401).json({ error: 'Please sign in again.' })
    req.user = user
    next()
  }

  const api = express.Router()
  app.use('/api', api)
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    // A cross-origin browser cannot send this header without a successful CORS preflight.
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && req.get('X-UniMate-Request') !== '1') {
      return res.status(403).json({ error: 'Request was rejected.' })
    }
    next()
  })
  api.use(express.json({ limit: '12kb' }))

  api.get('/health', (_req, res) => res.json({ ok: true }))
  api.get('/auth/config', (_req, res) => res.json({ allowedDomains }))

  api.post('/auth/register', async (req, res) => {
    if (!limit(res, `register/ip/${req.ip}`, 20, 15 * minute)) return
    const email = normalizeEmail(req.body?.email)
    if (!email || (!allowedDomains.includes('*') && !allowedDomains.includes(email.split('@')[1]))) {
      return res.status(400).json({ error: 'Use an email address from an allowed domain.' })
    }
    if (!limit(res, `resend/email/${email}`, 1, minute) || !limit(res, `register/email/${email}`, 5, 60 * minute)) return

    const id = randomBytes(24).toString('hex')
    if (!getUserByEmail.get(email)) {
      const code = String(randomInt(1_000_000)).padStart(6, '0')
      db.prepare('INSERT INTO verification_codes (id, email, code_hash, expires_at) VALUES (?, ?, ?, ?)')
        .run(id, email, signCode(id, code), Date.now() + 10 * minute)
      try {
        await sendCode(email, code)
      } catch (error) {
        removeChallenge.run(id)
        console.error('UniMate email delivery failed.', { code: error.code, responseCode: error.responseCode })
        return res.status(503).json({ error: 'Email delivery is temporarily unavailable. Try again in a minute.' })
      }
    }
    res.status(202).json({ challengeId: id })
  })

  api.post('/auth/verify', async (req, res) => {
    if (!limit(res, `verify/ip/${req.ip}`, 30, 15 * minute)) return
    const { challengeId, code, password } = req.body || {}
    const name = readName(req.body?.name)
    if (typeof challengeId !== 'string' || !/^[a-f0-9]{48}$/.test(challengeId) ||
        typeof code !== 'string' || !/^\d{6}$/.test(code) || !name || !validPassword(password)) {
      return res.status(400).json({ error: 'Enter your name, the six-digit code and a password of at least 12 characters.' })
    }

    const challenge = getChallenge.get(challengeId)
    const available = row => row && row.expires_at > Date.now() && row.attempts < maxAttempts
    const invalidCode = () => res.status(400).json({ error: 'This code is invalid or expired. Request a new code if needed.' })
    if (!available(challenge)) return invalidCode()
    if (!matchesHex(challenge.code_hash, signCode(challengeId, code))) {
      db.prepare('UPDATE verification_codes SET attempts = attempts + 1 WHERE id = ?').run(challengeId)
      return invalidCode()
    }

    const passwordHash = await hashPassword(password)
    const account = transaction(db, () => {
      if (!available(getChallenge.get(challengeId)) || getUserByEmail.get(challenge.email)) return
      const { lastInsertRowid: id } = db.prepare('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(challenge.email, name, passwordHash, Date.now())
      removeEmailChallenges.run(challenge.email)
      return { user: { id, email: challenge.email, name }, token: createSession(req, id) }
    })
    if (!account) return invalidCode()
    res.cookie(cookieName, account.token, { ...cookies, maxAge: sessionLifetime }).status(201).json({ user: account.user })
  })

  api.post('/auth/login', async (req, res) => {
    if (!limit(res, `login/ip/${req.ip}`, 60, 15 * minute)) return
    const email = normalizeEmail(req.body?.email)
    const password = req.body?.password
    const invalidCredentials = () => res.status(401).json({ error: 'Email or password is incorrect.' })
    if (!email || typeof password !== 'string' || Buffer.byteLength(password) > 512) return invalidCredentials()
    if (!limit(res, `login/email/${email}`, 12, 15 * minute)) return

    const user = getUserByEmail.get(email)
    const stored = user?.password_hash || dummyHash
    const candidate = await hashPassword(password, stored.split(':')[0])
    if (!matchesHex(stored.split(':')[1], candidate.split(':')[1]) || !user) return invalidCredentials()
    const token = transaction(db, () => createSession(req, user.id))
    res.cookie(cookieName, token, { ...cookies, maxAge: sessionLifetime }).json({ user: publicUser(user) })
  })

  api.post('/auth/logout', (req, res) => {
    const token = getToken(req)
    if (token) removeSession.run(digest(token))
    res.clearCookie(cookieName, cookies).status(204).end()
  })

  api.get('/me', requireUser, (req, res) => res.json({ user: req.user }))
  api.patch('/me', requireUser, (req, res) => {
    const name = readName(req.body?.name)
    if (!name) return res.status(400).json({ error: 'Enter a name between 2 and 80 characters.' })
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id)
    res.json({ user: { ...req.user, name } })
  })

  const postFields = `
    SELECT posts.id, posts.user_id AS authorId, users.name AS author, posts.body,
      posts.created_at AS createdAt,
      (SELECT COUNT(*) FROM post_likes AS l WHERE l.post_id = posts.id) AS likes,
      EXISTS (SELECT 1 FROM post_likes AS l WHERE l.post_id = posts.id AND l.user_id = ?) AS liked
    FROM posts JOIN users ON users.id = posts.user_id
  `
  const recentPosts = db.prepare(`${postFields} ORDER BY posts.id DESC LIMIT 50`)
  const postById = db.prepare(`${postFields} WHERE posts.id = ?`)
  const formatPost = post => ({ ...post, liked: Boolean(post.liked) })

  api.get('/feed', requireUser, (req, res) => {
    const { count } = db.prepare('SELECT COUNT(*) AS count FROM users').get()
    res.json({ posts: recentPosts.all(req.user.id).map(formatPost), memberCount: count })
  })

  api.post('/posts', requireUser, (req, res) => {
    if (!limit(res, `posts/${req.user.id}`, 15, minute)) return
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : ''
    if (!body || body.length > 2000) return res.status(400).json({ error: 'Enter a post between 1 and 2,000 characters.' })
    const { lastInsertRowid: id } = db.prepare('INSERT INTO posts (user_id, body, created_at) VALUES (?, ?, ?)')
      .run(req.user.id, body, Date.now())
    res.status(201).json({ post: formatPost(postById.get(req.user.id, id)) })
  })

  api.put('/posts/:id/like', requireUser, (req, res) => {
    const id = Number(req.params.id)
    const liked = req.body?.liked
    if (!Number.isSafeInteger(id) || id < 1 || typeof liked !== 'boolean') {
      return res.status(400).json({ error: 'Invalid like request.' })
    }
    const post = transaction(db, () => {
      if (!db.prepare('SELECT id FROM posts WHERE id = ?').get(id)) return
      if (liked) db.prepare('INSERT INTO post_likes VALUES (?, ?) ON CONFLICT DO NOTHING').run(id, req.user.id)
      else db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(id, req.user.id)
      return postById.get(req.user.id, id)
    })
    if (!post) return res.status(404).json({ error: 'Post was not found.' })
    res.json({ post: formatPost(post) })
  })

  api.use((_req, res) => res.status(404).json({ error: 'Not found.' }))
  if (distPath) app.use(express.static(distPath, { setHeaders: res => res.setHeader('X-Content-Type-Options', 'nosniff') }))
  app.use((error, _req, res, _next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON request.' })
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' })
    console.error('UniMate request failed.', error.code || error.name)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  })

  return { app, close: () => { clearInterval(cleanup); db.close() } }
}
