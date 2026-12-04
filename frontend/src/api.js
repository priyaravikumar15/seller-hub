// Small API client. Set VITE_API_URL when the API runs on a different domain from the app.
export const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

export const getToken = () => localStorage.getItem('sh_token')
export const setToken = (t) => (t ? localStorage.setItem('sh_token', t) : localStorage.removeItem('sh_token'))

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

function message(data, status) {
  if (data && typeof data.detail === 'string') return data.detail
  if (data && Array.isArray(data.detail)) {
    // FastAPI validation errors: show the first one in plain words
    const d = data.detail[0]
    const field = (d.loc || []).slice(-1)[0]
    return field ? `${String(field).replace(/_/g, ' ')}: ${d.msg}` : d.msg
  }
  return status >= 500 ? 'Server error. Please try again.' : 'Request failed'
}

export async function api(path, { method = 'GET', body, form, auth = true } = {}) {
  const headers = {}
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let res
  try {
    res = await fetch(BASE + path, { method, headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined) })
  } catch {
    throw new ApiError('No internet connection', 0)
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null
  if (!res.ok) {
    if (res.status === 401 && auth) window.dispatchEvent(new Event('sh-logout'))
    throw new ApiError(message(data, res.status), res.status)
  }
  return data
}

export async function download(path, filename) {
  const res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${getToken()}` } })
  if (!res.ok) throw new ApiError('Download failed', res.status)
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export const img = (u) => (!u ? '' : u.startsWith('http') ? u : BASE + u)
