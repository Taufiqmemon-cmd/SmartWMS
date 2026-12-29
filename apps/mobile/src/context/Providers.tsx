import React, { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

interface User {
  id: string;
  name: string;
  username: string | null;
  email: string;
  role: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  expiresAt: Date | null;
  isLoading: boolean;
  sessionError: string | null;
  login: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const API_BASE_KEY = 'smartwms_api_base';
const TOKEN_KEY = 'smartwms_session_token';
const EXPIRES_KEY = 'smartwms_session_expires';
const USER_KEY = 'smartwms_user';

function normalizeApiBase(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('API URL must be a valid absolute URL');
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new Error('API URL must not contain credentials, query parameters, or fragments');
  }
  if (url.protocol !== 'https:' && (__DEV__ === false || url.protocol !== 'http:')) {
    throw new Error('API URL must use HTTPS outside development');
  }

  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

function defaultApiBase(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return normalizeApiBase(configured);
  if (!__DEV__) throw new Error('EXPO_PUBLIC_API_URL must be configured for production builds');
  return Platform.OS === 'android' ? 'http://10.0.2.2:4001' : 'http://localhost:4001';
}

async function getApiBase(): Promise<string> {
  const stored = await SecureStore.getItemAsync(API_BASE_KEY);
  return normalizeApiBase(stored || defaultApiBase());
}

async function responseError(response: Response, fallback: string): Promise<Error> {
  try {
    const body = await response.json() as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    if (message) return new Error(message);
  } catch {
    return new Error(fallback);
  }
  return new Error(fallback);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const saveSession = async (newToken: string, newExpiresAt: Date, newUser: User) => {
    await Promise.all([
      SecureStore.setItemAsync(TOKEN_KEY, newToken),
      SecureStore.setItemAsync(EXPIRES_KEY, newExpiresAt.toISOString()),
      SecureStore.setItemAsync(USER_KEY, JSON.stringify(newUser)),
    ]);
    setToken(newToken);
    setExpiresAt(newExpiresAt);
    setUser(newUser);
    setSessionError(null);
  };

  const clearSession = async () => {
    setToken(null);
    setExpiresAt(null);
    setUser(null);
    await Promise.all([
      SecureStore.deleteItemAsync(TOKEN_KEY),
      SecureStore.deleteItemAsync(EXPIRES_KEY),
      SecureStore.deleteItemAsync(USER_KEY),
    ]);
  };

  const loadSession = async () => {
    try {
      const [storedToken, storedExpires, storedUser] = await Promise.all([
        SecureStore.getItemAsync(TOKEN_KEY),
        SecureStore.getItemAsync(EXPIRES_KEY),
        SecureStore.getItemAsync(USER_KEY),
      ]);

      if (storedToken && storedExpires && storedUser) {
        const expires = new Date(storedExpires);
        if (!Number.isFinite(expires.getTime()) || expires <= new Date()) {
          await clearSession();
          return;
        }
        const savedUser = JSON.parse(storedUser) as User;
        if (!savedUser.id || !savedUser.email || !savedUser.role) {
          await clearSession();
          return;
        }

        const apiBase = await getApiBase();
        const response = await fetch(`${apiBase}/auth/me`, {
          headers: { Authorization: `Bearer ${storedToken}` },
        });
        if (response.status === 401) {
          await clearSession();
          return;
        }
        if (!response.ok) throw await responseError(response, 'Could not verify the saved session');
        const currentUser = await response.json() as User;
        await SecureStore.setItemAsync(USER_KEY, JSON.stringify(currentUser));
        setToken(storedToken);
        setExpiresAt(expires);
        setUser(currentUser);
      }
    } catch (e) {
      setSessionError(e instanceof Error ? e.message : 'Failed to restore session');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSession();
  }, []);

  const login = async (identifier: string, password: string) => {
    const apiBase = await getApiBase();
    const response = await fetch(`${apiBase}/auth/mobile/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });

    if (!response.ok) throw await responseError(response, 'Login failed');
    const data = await response.json() as { token: string; user: User; expiresAt: string };
    if (!data.token || !data.expiresAt || !data.user?.id) throw new Error('The server returned an invalid login response');

    const expiresAt = new Date(data.expiresAt);
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date()) throw new Error('The server returned an invalid session expiry');
    await saveSession(data.token, expiresAt, data.user);
  };

  const logout = async () => {
    let logoutError: Error | null = null;
    if (token) {
      try {
        const apiBase = await getApiBase();
        const response = await fetch(`${apiBase}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) logoutError = await responseError(response, 'The server could not revoke this session');
      } catch (e) {
        logoutError = e instanceof Error ? e : new Error('The server could not revoke this session');
      }
    }
    await clearSession();
    if (logoutError) throw logoutError;
  };

  const refreshSession = async () => {
    setIsLoading(true);
    await loadSession();
  };

  return (
    <AuthContext.Provider value={{ user, token, expiresAt, isLoading, sessionError, login, logout, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}

interface ApiContextType {
  apiBase: string;
  apiConfigError: string;
  setApiBase: (base: string) => Promise<void>;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  apiFetchAll: <T>(path: string, pageSize?: number) => Promise<T[]>;
}

const ApiContext = createContext<ApiContextType | undefined>(undefined);

export function ApiProvider({ children }: { children: ReactNode }) {
  const [apiBase, setApiBaseState] = useState<string>(() => {
    try {
      return defaultApiBase();
    } catch {
      return '';
    }
  });
  const [apiConfigError, setApiConfigError] = useState('');
  const { token } = useAuth();

  const setApiBase = useCallback(async (base: string) => {
    const normalized = normalizeApiBase(base);
    await SecureStore.setItemAsync(API_BASE_KEY, normalized);
    setApiBaseState(normalized);
    setApiConfigError('');
  }, []);

  const apiFetch = useCallback(async (path: string, init: RequestInit = {}): Promise<Response> => {
    if (!apiBase) throw new Error('Configure EXPO_PUBLIC_API_URL before using the mobile app');
    const url = path.startsWith('http') ? path : `${apiBase}${path}`;
    const headers = new Headers(init.headers);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { ...init, headers });
  }, [apiBase, token]);

  const apiFetchAll = useCallback(async <T,>(path: string, pageSize = 100): Promise<T[]> => {
    const results: T[] = [];
    let page = 1;
    let pageCount = 1;
    do {
      const separator = path.includes('?') ? '&' : '?';
      const response = await apiFetch(`${path}${separator}page=${page}&pageSize=${pageSize}`);
      if (!response.ok) throw await responseError(response, 'Failed to load reference data');
      const payload = await response.json() as { data?: T[]; pageCount?: number } | T[];
      if (Array.isArray(payload)) return payload;
      if (!Array.isArray(payload.data)) throw new Error('The server returned an invalid paginated response');
      results.push(...payload.data);
      pageCount = Number.isInteger(payload.pageCount) && payload.pageCount! > 0 ? payload.pageCount! : 1;
      page++;
    } while (page <= pageCount);
    return results;
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    void getApiBase()
      .then((base) => {
        if (active) {
          setApiBaseState(base);
          setApiConfigError('');
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setApiBaseState('');
          setApiConfigError(cause instanceof Error ? cause.message : 'Could not load API configuration');
        }
      });
    return () => { active = false; };
  }, []);

  return <ApiContext.Provider value={{ apiBase, apiConfigError, setApiBase, apiFetch, apiFetchAll }}>{children}</ApiContext.Provider>;
}

export function useApi() {
  const context = useContext(ApiContext);
  if (!context) throw new Error('useApi must be used within ApiProvider');
  return context;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <ApiProvider>{children}</ApiProvider>
    </AuthProvider>
  );
}
