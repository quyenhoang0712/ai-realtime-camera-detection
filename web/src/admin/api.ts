export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export async function request(path: string, fallback: string, options?: RequestInit) {
  const res = await fetch('/api/admin/' + path, {
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    ...options,
  })
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error || fallback)
  return data
}

export const post = (value: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(value),
})

