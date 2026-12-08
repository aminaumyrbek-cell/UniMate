import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from './app.mjs'

async function start(options) {
  const { app, close } = createApp(options)
  const listener = await new Promise(resolve => {
    const httpServer = app.listen(0, '127.0.0.1', () => resolve(httpServer))
  })
  return {
    base: `http://127.0.0.1:${listener.address().port}/api`,
    stop: async () => {
      await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()))
      close()
    },
  }
}

function client(server) {
  let cookie = ''
  return {
    get cookie() { return cookie },
    async request(path, method = 'GET', body, extraHeaders = {}) {
      const response = await fetch(server().base + path, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-UniMate-Request': '1', Cookie: cookie, ...extraHeaders },
        body: JSON.stringify(body),
      })
      const setCookie = response.headers.get('Set-Cookie')
      if (setCookie) cookie = setCookie.split(';')[0]
      return { response, status: response.status, body: response.status === 204 ? null : await response.json() }
    },
  }
}

test('verifies email ownership and preserves separate profiles, sessions, posts and likes', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'unimate-'))
  const databasePath = join(folder, 'test.sqlite')
  const mail = new Map()
  const options = {
    databasePath,
    secret: 'a test secret with at least 32 bytes',
    production: true,
    async sendCode(email, code) { mail.set(email, code) },
  }
  let server = await start(options)
  t.after(async () => { await server.stop(); await rm(folder, { recursive: true, force: true }) })

  const alice = client(() => server)
  const bob = client(() => server)
  const anonymous = client(() => server)
  const aliceEmail = 'alice@iitu.edu.kz'
  const bobEmail = 'bob@iitu.edu.kz'
  const alicePassword = 'example-password-alice'
  const bobPassword = 'example-password-bob'

  assert.equal((await anonymous.request('/feed')).status, 401)
  assert.equal((await anonymous.request('/posts', 'POST', { body: 'Anonymous' })).status, 401)
  assert.equal((await alice.request('/auth/register', 'POST', { email: 'alice@example.com' })).status, 400)
  assert.equal((await alice.request('/auth/register', 'POST', { email: aliceEmail }, { 'X-UniMate-Request': '0' })).status, 403)
  const registration = await alice.request('/auth/register', 'POST', { email: ' Alice@IITU.edu.kz ' })
  assert.equal(registration.status, 202)
  assert.deepEqual(Object.keys(registration.body), ['challengeId'])
  const { challengeId } = registration.body
  const code = mail.get(aliceEmail)
  assert.match(code, /^\d{6}$/)
  assert.equal((await alice.request('/auth/login', 'POST', { email: aliceEmail, password: alicePassword })).status, 401)
  assert.equal((await alice.request('/auth/register', 'POST', { email: aliceEmail })).status, 429)

  const aliceRegistration = { challengeId, code, name: 'Alice', password: alicePassword }
  const wrongCode = code === '000000' ? '111111' : '000000'
  assert.equal((await alice.request('/auth/verify', 'POST', { ...aliceRegistration, code: wrongCode })).status, 400)
  const verified = await alice.request('/auth/verify', 'POST', aliceRegistration)
  assert.equal(verified.status, 201)
  assert.match(verified.response.headers.get('Set-Cookie'), /HttpOnly; Secure; SameSite=Lax/)
  assert.equal((await anonymous.request('/auth/verify', 'POST', aliceRegistration)).status, 400)

  const bobRegistration = await bob.request('/auth/register', 'POST', { email: bobEmail })
  assert.equal(bobRegistration.status, 202)
  const bobDetails = { ...bobRegistration.body, code: mail.get(bobEmail), name: 'Bob', password: bobPassword }
  const competingClient = client(() => server)
  const simultaneous = await Promise.all([
    bob.request('/auth/verify', 'POST', bobDetails),
    competingClient.request('/auth/verify', 'POST', bobDetails),
  ])
  assert.deepEqual(simultaneous.map(result => result.status).sort(), [201, 400])
  assert.equal((await bob.request('/auth/login', 'POST', { email: bobEmail, password: bobPassword })).status, 200)

  const aliceId = verified.body.user.id
  assert.notEqual((await bob.request('/me')).body.user.id, aliceId)
  await bob.request('/me', 'PATCH', { id: aliceId, name: 'Bob Student', email: aliceEmail })
  assert.equal((await alice.request('/me')).body.user.name, 'Alice')
  assert.equal((await bob.request('/me')).body.user.email, bobEmail)
  assert.equal((await bob.request('/me')).body.user.name, 'Bob Student')

  const published = await alice.request('/posts', 'POST', { body: 'Hello from campus', userId: -1 })
  assert.equal(published.status, 201)
  assert.equal(published.body.post.authorId, aliceId)
  const { id } = published.body.post
  assert.equal((await bob.request('/feed')).body.memberCount, 2)
  assert.equal((await bob.request('/feed')).body.posts[0].body, 'Hello from campus')
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await bob.request(`/posts/${id}/like`, 'PUT', { liked: true })
    assert.equal(result.body.post.likes, 1)
    assert.equal(result.body.post.liked, true)
  }
  assert.equal((await alice.request('/feed')).body.posts[0].liked, false)

  const db = new DatabaseSync(databasePath, { readOnly: true })
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(aliceId)
  assert.match(row.password_hash, /^[a-f0-9]{32}:[a-f0-9]{128}$/)
  assert.notEqual(row.password_hash, alicePassword)
  const { token_hash: tokenHash } = db.prepare('SELECT token_hash FROM sessions LIMIT 1').get()
  assert(!alice.cookie.includes(tokenHash))
  db.close()

  await server.stop()
  server = await start(options)
  assert.equal((await bob.request('/me')).body.user.name, 'Bob Student')
  assert.equal((await bob.request('/feed')).body.posts[0].liked, true)
  const previousCookie = bob.cookie
  assert.equal((await bob.request('/auth/logout', 'POST')).status, 204)
  assert.equal((await bob.request('/me', 'GET', undefined, { Cookie: previousCookie })).status, 401)
  assert.equal((await bob.request('/auth/login', 'POST', { email: bobEmail, password: alicePassword })).status, 401)
  assert.equal((await bob.request('/auth/login', 'POST', { email: bobEmail, password: bobPassword })).status, 200)
  assert.equal((await bob.request(`/posts/${id}/like`, 'PUT', { liked: false })).body.post.likes, 0)
})

test('rejects expired codes and codes with five wrong attempts', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'unimate-'))
  const databasePath = join(folder, 'test.sqlite')
  let code
  const server = await start({
    databasePath,
    allowedDomains: ['*'],
    secret: 'a test secret with at least 32 bytes',
    async sendCode(_email, value) { code = value },
  })
  t.after(async () => { await server.stop(); await rm(folder, { recursive: true, force: true }) })
  const browser = client(() => server)

  let registration = await browser.request('/auth/register', 'POST', { email: 'a@example.com' })
  const verify = (id, value) => browser.request('/auth/verify', 'POST', {
    challengeId: id, code: value, name: 'Student', password: 'example-password',
  })
  const db = new DatabaseSync(databasePath)
  db.prepare('UPDATE verification_codes SET expires_at = 0 WHERE id = ?').run(registration.body.challengeId)
  db.close()
  assert.equal((await verify(registration.body.challengeId, code)).status, 400)

  registration = await browser.request('/auth/register', 'POST', { email: 'b@example.com' })
  const wrong = code === '000000' ? '111111' : '000000'
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await verify(registration.body.challengeId, wrong)).status, 400)
  }
  assert.equal((await verify(registration.body.challengeId, code)).status, 400)
})
