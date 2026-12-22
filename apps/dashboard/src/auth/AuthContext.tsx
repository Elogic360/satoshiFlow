import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DashboardApiClient } from '../api/client.js';
import type {
  AuthSessionResponse,
  LoginRequest,
  MerchantPublic,
  RegisterMerchantRequest,
  UserPublic,
} from '../api/types.js';

const MERCHANT_KEY = 'sf_dashboard_merchant';
const USER_KEY = 'sf_dashboard_user';

function readStoredSession(): AuthState {
  try {
    const merchantRaw = sessionStorage.getItem(MERCHANT_KEY);
    const userRaw = sessionStorage.getItem(USER_KEY);
    if (!merchantRaw || !userRaw) {
      return { merchant: null, user: null };
    }
    return {
      merchant: JSON.parse(merchantRaw) as MerchantPublic,
      user: JSON.parse(userRaw) as UserPublic,
    };
  } catch {
    return { merchant: null, user: null };
  }
}

function persistSession(session: AuthSessionResponse | null): void {
  if (!session) {
    sessionStorage.removeItem(MERCHANT_KEY);
    sessionStorage.removeItem(USER_KEY);
    return;
  }
  sessionStorage.setItem(MERCHANT_KEY, JSON.stringify(session.merchant));
  sessionStorage.setItem(USER_KEY, JSON.stringify(session.user));
}

interface AuthState {
  merchant: AuthSessionResponse['merchant'] | null;
  user: AuthSessionResponse['user'] | null;
}

export interface AuthContextValue extends AuthState {
  client: DashboardApiClient;
  isAuthenticated: boolean;
  login: (body: LoginRequest) => Promise<void>;
  register: (body: RegisterMerchantRequest) => Promise<void>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider(props: { children: ReactNode }) {
  const [client] = useState(() => new DashboardApiClient());
  const [state, setState] = useState<AuthState>(() =>
    client.hasSession ? readStoredSession() : { merchant: null, user: null },
  );

  const applySession = useCallback((session: AuthSessionResponse) => {
    persistSession(session);
    setState({ merchant: session.merchant, user: session.user });
  }, []);

  const login = useCallback(
    async (body: LoginRequest) => {
      const session = await client.login(body);
      applySession(session);
    },
    [applySession, client],
  );

  const register = useCallback(
    async (body: RegisterMerchantRequest) => {
      const session = await client.registerMerchant(body);
      applySession(session);
    },
    [applySession, client],
  );

  const logout = useCallback(() => {
    client.clearTokens();
    persistSession(null);
    setState({ merchant: null, user: null });
  }, [client]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      client,
      isAuthenticated: client.hasSession && state.merchant !== null,
      login,
      register,
      logout,
    }),
    [client, login, logout, register, state],
  );

  return <AuthContext.Provider value={value}>{props.children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}