import { type ReactNode } from 'react';
import type { DashboardApiClient } from '../api/client.js';
import { AuthContext, type AuthContextValue } from '../auth/AuthContext.js';
import type { MerchantPublic, UserPublic } from '../api/types.js';

const defaultMerchant: MerchantPublic = {
  id: 'mrc_test',
  name: 'Test Merchant',
  slug: 'test-merchant',
};

const defaultUser: UserPublic = {
  id: 'usr_test',
  email: 'owner@test.example',
  role: 'OWNER',
};

export function MockAuthProvider(props: {
  children: ReactNode;
  client: DashboardApiClient;
  overrides?: Partial<AuthContextValue>;
}) {
  const value: AuthContextValue = {
    merchant: defaultMerchant,
    user: defaultUser,
    client: props.client,
    isAuthenticated: true,
    login: async () => {},
    register: async () => {},
    logout: () => {},
    ...props.overrides,
  };

  return <AuthContext.Provider value={value}>{props.children}</AuthContext.Provider>;
}