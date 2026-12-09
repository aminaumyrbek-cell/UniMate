export type User = { id: number; name: string; email: string }

export type Post = {
  id: number
  authorId: number
  author: string
  body: string
  createdAt: number
  likes: number
  liked: boolean
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public retryAfter = 0) {
    super(message)
  }
}

const SESSION_KEY = 'unimate-demo-session'
const USERS_KEY = 'unimate-demo-users'
const POSTS_KEY = 'unimate-demo-posts'

type StoredUser = User
type StoredPost = Post

function read<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? JSON.parse(value) as T : fallback
  } catch {
    return fallback
  }
}

function write<T>(key: string, value: T) {
  localStorage.setItem(key, JSON.stringify(value))
}

function seedPosts(): StoredPost[] {
  return [
    { id: 1, authorId: 101, author: 'Aruzhan S.', body: 'Hi everyone! Any recommendations for an affordable lunch place near IITU? 🍜', createdAt: Date.now() - 3600000, likes: 8, liked: false },
    { id: 2, authorId: 102, author: 'Daniyar K.', body: 'Looking for classmates who are interested in web development and side projects. Let’s connect!', createdAt: Date.now() - 7200000, likes: 12, liked: false },
    { id: 3, authorId: 103, author: 'Madina A.', body: 'Good luck with your classes this week! Remember to take breaks and enjoy campus life ✨', createdAt: Date.now() - 86400000, likes: 16, liked: false },
  ]
}

function getPosts(): StoredPost[] {
  const posts = read<StoredPost[] | null>(POSTS_KEY, null)
  if (posts) return posts
  const initial = seedPosts()
  write(POSTS_KEY, initial)
  return initial
}

function currentUser(): StoredUser | null {
  return read<StoredUser | null>(SESSION_KEY, null)
}

function response<T>(data: T): T {
  return data
}

/**
 * GitHub Pages is static hosting and cannot run the Express API.
 * This demo adapter stores sample users and posts in this browser only.
 * It is intentionally not real authentication or shared cloud storage.
 */
export async function api<T>(path: string, method = 'GET', body?: Record<string, unknown>): Promise<T> {
  await Promise.resolve()
  const user = currentUser()

  if (path === '/me' && method === 'GET') {
    if (!user) throw new ApiError('Please sign in to continue.', 401)
    return response({ user } as T)
  }

  if (path === '/auth/login' && method === 'POST') {
    const email = String(body?.email ?? '').trim().toLowerCase()
    const name = email.split('@')[0]?.replace(/[._-]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()) || 'Student'
    const users = read<StoredUser[]>(USERS_KEY, [])
    let account = users.find(item => item.email === email)
    if (!account) {
      account = { id: Date.now(), name, email }
      write(USERS_KEY, [...users, account])
    }
    write(SESSION_KEY, account)
    return response({ user: account } as T)
  }

  if (path === '/auth/register' && method === 'POST') {
    const email = String(body?.email ?? '').trim().toLowerCase()
    const name = String(body?.name ?? '').trim()
    if (!email || !name) throw new ApiError('Enter your name and email.', 400)
    const users = read<StoredUser[]>(USERS_KEY, [])
    const account = users.find(item => item.email === email) ?? { id: Date.now(), name, email }
    write(USERS_KEY, [...users.filter(item => item.email !== email), account])
    write(SESSION_KEY, account)
    return response({ user: account } as T)
  }

  if (path === '/auth/logout' && method === 'POST') {
    localStorage.removeItem(SESSION_KEY)
    return undefined as T
  }

  if (path === '/me' && method === 'PATCH') {
    if (!user) throw new ApiError('Please sign in again.', 401)
    const name = String(body?.name ?? '').trim()
    if (name.length < 2) throw new ApiError('Name must contain at least 2 characters.', 400)
    const updated = { ...user, name }
    write(SESSION_KEY, updated)
    const users = read<StoredUser[]>(USERS_KEY, [])
    write(USERS_KEY, users.map(item => item.id === updated.id ? updated : item))
    return response({ user: updated } as T)
  }

  if (path === '/feed' && method === 'GET') {
    const posts = getPosts().map(post => ({ ...post, liked: Boolean(post.liked) }))
    return response({ posts, memberCount: Math.max(24, read<StoredUser[]>(USERS_KEY, []).length + 24) } as T)
  }

  if (path === '/posts' && method === 'POST') {
    if (!user) throw new ApiError('Please sign in to post.', 401)
    const text = String(body?.body ?? '').trim()
    if (!text) throw new ApiError('Write something before publishing.', 400)
    const posts = getPosts()
    const post: StoredPost = { id: Date.now(), authorId: user.id, author: user.name, body: text, createdAt: Date.now(), likes: 0, liked: false }
    write(POSTS_KEY, [post, ...posts].slice(0, 100))
    return response({ post } as T)
  }

  const likeMatch = path.match(/^\/posts\/(\d+)\/like$/)
  if (likeMatch && method === 'PUT') {
    const id = Number(likeMatch[1])
    const liked = Boolean(body?.liked)
    let updated: StoredPost | undefined
    const posts = getPosts().map(post => {
      if (post.id !== id) return post
      updated = { ...post, liked, likes: Math.max(0, post.likes + (liked === post.liked ? 0 : liked ? 1 : -1)) }
      return updated
    })
    write(POSTS_KEY, posts)
    if (!updated) throw new ApiError('Post not found.', 404)
    return response({ post: updated } as T)
  }

  throw new ApiError('This demo feature is not available yet.', 404)
}
