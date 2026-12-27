const API_BASE = import.meta.env.VITE_API_URL || '';

export function getAuthToken(): string | null {
  return sessionStorage.getItem('brlt_token');
}

export function setAuthToken(token: string | null) {
  if (token) sessionStorage.setItem('brlt_token', token);
  else sessionStorage.removeItem('brlt_token');
}

export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !path.includes('/api/auth/login')) {
    setAuthToken(null);
    window.dispatchEvent(new CustomEvent('brlt:unauthorized'));
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    if (contentType.includes('application/json')) {
      const err = await res.json();
      let msg = err.error || 'Request failed';
      if (Array.isArray(err.details) && err.details.length > 0) {
        const first = err.details
          .map((d: any) => (d.path ? `${d.path}: ${d.message}` : d.message))
          .join(' • ');
        msg = `${msg}: ${first}`;
      }
      throw new ApiError(res.status, msg, err.details);
    }
    throw new ApiError(res.status, `Request failed (${res.status})`);
  }

  if (contentType.includes('application/json')) {
    return res.json();
  }
  return (await res.text()) as unknown as T;
}

export async function apiFetchBlob(path: string): Promise<{ blob: Blob; contentType: string; filename?: string }> {
  const token = getAuthToken();
  const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
  const res = await fetch(`${API_BASE}${path}`, {
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new ApiError(res.status, 'Failed to fetch protected file');
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  return {
    blob,
    contentType: res.headers.get('content-type') || blob.type,
    filename: match?.[1],
  };
}

export async function downloadAuthenticatedFile(path: string, fallbackName: string) {
  const { blob, filename } = await apiFetchBlob(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
