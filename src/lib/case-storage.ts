import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
const apiUrl = configuredApiUrl
  ?.replace(/\/+$/, '')
  .replace(
    /^http:\/\/(localhost|127\.0\.0\.1)(?=:|\/|$)/i,
    Platform.OS === 'android' ? 'http://10.0.2.2' : 'http://localhost',
  );

let pendingSave: Promise<void> = Promise.resolve();
let sessionToken: string | null = null;

const sessionStorageKey = 'guardiao-session-token';

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function setSessionToken(token: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') {
      if (token) localStorage.setItem(sessionStorageKey, token);
      else localStorage.removeItem(sessionStorageKey);
    }
    sessionToken = token;
    return;
  }
  if (token) await SecureStore.setItemAsync(sessionStorageKey, token);
  else await SecureStore.deleteItemAsync(sessionStorageKey);
  sessionToken = token;
}

export async function restoreSessionToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    sessionToken = typeof localStorage === 'undefined' ? null : localStorage.getItem(sessionStorageKey);
  } else {
    sessionToken = await SecureStore.getItemAsync(sessionStorageKey);
  }
  return sessionToken;
}

export async function authRequest<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, body === undefined ? { method: 'GET' } : { method: 'POST', body: JSON.stringify(body) });
}

function getApiUrl(): string {
  if (!apiUrl) {
    throw new Error('Configure EXPO_PUBLIC_API_URL no arquivo .env do app.');
  }
  return apiUrl;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new Error('Não foi possível conectar à API. Verifique a rede e o endereço configurado.');
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    throw new ApiError(payload?.error || `A API respondeu com erro (${response.status}).`, response.status);
  }

  return response.json() as Promise<T>;
}

export async function loadContracts<T>(): Promise<T> {
  const result = await request<{ contracts: T }>('/api/contracts');
  return result.contracts;
}

export function saveContracts<T>(contracts: T): Promise<void> {
  const save = pendingSave.catch(() => undefined).then(async () => {
    await request<{ saved: boolean }>('/api/contracts', {
      method: 'PUT',
      body: JSON.stringify({ contracts }),
    });
  });
  pendingSave = save;
  return save;
}
