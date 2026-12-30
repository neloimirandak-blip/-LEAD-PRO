// In-memory auth token storage (never written to localStorage or sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...init, headers });
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message =
      (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
        ? payload.error
        : null) || 'Ocorreu um erro ao comunicar com o servidor. Por favor tente novamente.';
    throw new ApiError(message, response.status, payload);
  }

  return payload as T;
}

export async function downloadExportFile(format: 'xlsx' | 'csv', query: Record<string, string | undefined>) {
  const params = new URLSearchParams({ format });
  for (const [k, v] of Object.entries(query)) {
    if (v && v !== 'ALL') params.set(k, v);
  }

  const headers = new Headers();
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const response = await fetch(`/api/admin/export?${params.toString()}`, { headers });
  if (!response.ok) {
    let message = 'Falha ao exportar os dados.';
    try {
      const errData = await response.json();
      if (errData?.error) message = errData.error;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(message, response.status);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateStamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `lead-pro-leads-${dateStamp}.${format}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
