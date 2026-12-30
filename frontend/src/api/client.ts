export type Audience = 'business' | 'customer';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

let cafeId = localStorage.getItem('lb.cafe') ?? '';
export const getCafeId = () => cafeId;
export function setCafeId(id: string) {
  cafeId = id;
  localStorage.setItem('lb.cafe', id);
}

const refreshing: Partial<Record<Audience, Promise<boolean>>> = {};
function refresh(audience: Audience) {
  refreshing[audience] ??= fetch('/api/auth/refresh', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ audience }),
  })
    .then(async (r) => {
      await r.arrayBuffer(); // drain so the connection is released
      return r.ok;
    })
    .catch(() => false)
    .finally(() => delete refreshing[audience]);
  return refreshing[audience]!;
}

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  audience?: Audience;
}

export async function api<T = any>(path: string, options: Options = {}): Promise<T> {
  const audience = options.audience ?? (path.startsWith('/loyalty') ? 'customer' : 'business');
  const send = () => {
    const headers: Record<string, string> = {};
    const isForm = options.body instanceof FormData;
    if (options.body !== undefined && !isForm) headers['content-type'] = 'application/json';
    if (cafeId && path.startsWith('/cafe')) headers['x-cafe-id'] = cafeId;
    return fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: isForm ? (options.body as FormData) : options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  };
  let response: Response;
  try {
    response = await send();
    const canRefresh = !path.startsWith('/auth/') || path.startsWith('/auth/me');
    if (response.status === 401 && canRefresh && (await refresh(audience))) response = await send();
  } catch {
    throw new ApiError(0, 'OFFLINE', 'Cannot reach the server. Check your connection.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? 'The request failed');
  }
  return data as T;
}
