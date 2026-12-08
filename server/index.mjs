import { existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import nodemailer from 'nodemailer'
import { createApp } from './app.mjs'

const production = process.env.NODE_ENV === 'production'
const secret = process.env.AUTH_SECRET
const mailMode = process.env.MAIL_MODE || 'smtp'
const databasePath = resolve(process.env.DATABASE_PATH || 'data/unimate.sqlite')
const allowedDomains = (process.env.ALLOWED_EMAIL_DOMAINS || 'iitu.edu.kz')
  .split(',').map(domain => domain.trim().toLowerCase()).filter(Boolean)

if (!secret || Buffer.byteLength(secret) < 32) {
  throw new Error('Set AUTH_SECRET to a private value of at least 32 bytes.')
}
if (!allowedDomains.length || (allowedDomains.includes('*') && allowedDomains.length !== 1)) {
  throw new Error('Set ALLOWED_EMAIL_DOMAINS to email domains or a single *.')
}

let sendCode
if (mailMode === 'console' && !production) {
  sendCode = async (email, code) => console.info(`[UniMate development email] ${email}: ${code}`)
} else if (mailMode === 'smtp') {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env
  const smtpPort = Number(process.env.SMTP_PORT || 587)
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SMTP_FROM || !Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    throw new Error('Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM.')
  }
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: smtpPort,
    secure: smtpPort === 465,
    requireTLS: smtpPort !== 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
  })
  sendCode = async (email, code) => {
    await transport.sendMail({
      from: SMTP_FROM,
      to: email,
      subject: 'Your UniMate verification code',
      text: `Your UniMate verification code is ${code}. It expires in 10 minutes. If you didn’t request it, you can ignore this email.`,
    })
  }
} else {
  throw new Error('Set MAIL_MODE=smtp for production. Console email is available for development only.')
}

const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0)
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.')
}

const distPath = resolve('dist')
if (production && !existsSync(resolve(distPath, 'index.html'))) {
  throw new Error('Run npm run build before starting the production server.')
}

mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 })
const { app } = createApp({ databasePath, allowedDomains, sendCode, secret, production, trustProxyHops, distPath })
const port = Number(process.env.PORT || 3001)
app.listen(port, '0.0.0.0', () => console.info(`UniMate listening on port ${port}`))
