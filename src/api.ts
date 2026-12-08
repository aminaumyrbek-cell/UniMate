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

export async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-UniMate-Request': '1',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError('Could not reach UniMate. Check your connection and try again.', 0)
  }
  if (response.status === 204) return undefined as T
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    throw new ApiError(
      result?.error || 'UniMate is temporarily unavailable.',
      response.status,
      Number(response.headers.get('Retry-After')) || 0,
    )
  }
  return result as T
}
