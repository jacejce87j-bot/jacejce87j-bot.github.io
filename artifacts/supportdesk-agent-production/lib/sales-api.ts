import { tokenStorage } from '@/lib/storage';
import { fetchWithFallback } from '@/lib/api';

type AuthUserResponse = {
  user?: {
    role?: 'agent' | 'admin' | 'supervisor';
    isSalesperson?: boolean;
  } | null;
};

export type MobileModuleAccess = {
  hasSalesDeskAccess: boolean;
  isManager: boolean;
};

function getErrorMessage(payload: unknown, fallback: string) {
  if (payload && typeof payload === 'object') {
    const body = payload as { error?: unknown; message?: unknown };
    if (typeof body.error === 'string') return body.error;
    if (typeof body.message === 'string') return body.message;
  }
  return fallback;
}

export async function getMobileModuleAccess(): Promise<MobileModuleAccess> {
  const token = await tokenStorage.getItem('userToken');
  if (!token) throw new Error('Your session has expired. Please sign in again.');

  const response = await fetchWithFallback('/api/auth/user', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  const payload = await response.json().catch(() => null) as AuthUserResponse | null;
  if (!response.ok) {
    throw new Error(getErrorMessage(payload, `Unable to verify SalesDesk access (HTTP ${response.status}).`));
  }
  if (!payload?.user) throw new Error('Your session has expired. Please sign in again.');
  if (typeof payload.user.isSalesperson !== 'boolean') {
    throw new Error('The server did not return your SalesDesk access status.');
  }
  const isManager =
    payload.user.role === 'admin' || payload.user.role === 'supervisor';
  return {
    hasSalesDeskAccess: isManager || payload.user.isSalesperson,
    isManager,
  };
}

export async function salesRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await tokenStorage.getItem('userToken');
  if (!token) throw new Error('Your session has expired. Please sign in again.');

  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Accept', 'application/json');
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetchWithFallback(`/api/sales${path}`, { ...options, headers });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getErrorMessage(payload, `SalesDesk request failed (HTTP ${response.status}).`));
  }
  return payload as T;
}
