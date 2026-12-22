import { SignJWT, jwtVerify } from 'jose';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import {
  ROLE_PERMISSIONS,
  roleHasScope,
  type ApiKeyScope,
  type MerchantUserRole,
} from '@satoshiflow/validation';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import type { AppStore, MerchantRecord, MerchantUserRecord } from '../store/types.js';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

export interface AuthContext {
  merchantId: string;
  kind: 'jwt' | 'api_key';
  userId?: string;
  role?: MerchantUserRole;
  apiKeyId?: string;
  scopes: readonly ApiKeyScope[];
}

export class AuthService {
  private readonly accessSecret: Uint8Array;
  private readonly refreshSecret: Uint8Array;
  private readonly accessTtlSeconds = 15 * 60;
  private readonly refreshTtlSeconds = 7 * 24 * 60 * 60;

  constructor(
    private readonly store: AppStore,
    accessSecret: string,
    refreshSecret: string,
  ) {
    this.accessSecret = new TextEncoder().encode(accessSecret);
    this.refreshSecret = new TextEncoder().encode(refreshSecret);
  }

  async register(input: {
    merchantName: string;
    merchantSlug: string;
    email: string;
    password: string;
  }): Promise<{ merchant: MerchantRecord; user: MerchantUserRecord; tokens: TokenPair }> {
    const passwordHash = await hashPassword(input.password);
    try {
      const { merchant, user } = await this.store.createMerchant({
        name: input.merchantName,
        slug: input.merchantSlug,
        email: input.email,
        passwordHash,
        role: 'OWNER',
      });
      const tokens = await this.issueTokens(user);
      return { merchant, user, tokens };
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'CONFLICT') {
        throw new SatoshiFlowError({
          code: 'CONFLICT',
          message: error instanceof Error ? error.message : 'Conflict',
        });
      }
      throw error;
    }
  }

  async login(email: string, password: string): Promise<{
    merchant: MerchantRecord;
    user: MerchantUserRecord;
    tokens: TokenPair;
  }> {
    const user = await this.store.findUserByEmail(email);
    if (!user || !(await verifyPassword(user.passwordHash, password))) {
      throw new SatoshiFlowError({
        code: 'UNAUTHORIZED',
        message: 'Invalid email or password',
      });
    }
    const merchant = await this.store.findMerchantById(user.merchantId);
    if (!merchant) {
      throw new SatoshiFlowError({ code: 'INTERNAL', message: 'Merchant missing for user' });
    }
    const tokens = await this.issueTokens(user);
    return { merchant, user, tokens };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    try {
      const { payload } = await jwtVerify(refreshToken, this.refreshSecret, {
        algorithms: ['HS256'],
      });
      if (payload['typ'] !== 'refresh' || typeof payload['sub'] !== 'string') {
        throw new Error('bad typ');
      }
      const user = await this.store.findUserById(payload['sub']);
      if (!user) {
        throw new Error('missing user');
      }
      return this.issueTokens(user);
    } catch {
      throw new SatoshiFlowError({
        code: 'UNAUTHORIZED',
        message: 'Invalid refresh token',
      });
    }
  }

  async verifyAccessToken(token: string): Promise<AuthContext> {
    try {
      const { payload } = await jwtVerify(token, this.accessSecret, { algorithms: ['HS256'] });
      if (payload['typ'] !== 'access' || typeof payload['sub'] !== 'string') {
        throw new Error('bad typ');
      }
      const user = await this.store.findUserById(payload['sub']);
      if (!user) {
        throw new Error('missing user');
      }
      const role = user.role;
      return {
        merchantId: user.merchantId,
        kind: 'jwt',
        userId: user.id,
        role,
        scopes: [...ROLE_PERMISSIONS[role]],
      };
    } catch {
      throw new SatoshiFlowError({
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired access token',
      });
    }
  }

  assertScope(auth: AuthContext, scope: ApiKeyScope): void {
    if (auth.kind === 'jwt' && auth.role) {
      if (!roleHasScope(auth.role, scope)) {
        throw new SatoshiFlowError({
          code: 'FORBIDDEN',
          message: `Role ${auth.role} lacks scope ${scope}`,
        });
      }
      return;
    }
    if (!auth.scopes.includes(scope)) {
      throw new SatoshiFlowError({
        code: 'FORBIDDEN',
        message: `API key lacks scope ${scope}`,
      });
    }
  }

  private async issueTokens(user: MerchantUserRecord): Promise<TokenPair> {
    const accessToken = await new SignJWT({
      typ: 'access',
      mid: user.merchantId,
      role: user.role,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(`${this.accessTtlSeconds}s`)
      .sign(this.accessSecret);

    const refreshToken = await new SignJWT({
      typ: 'refresh',
      mid: user.merchantId,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(`${this.refreshTtlSeconds}s`)
      .sign(this.refreshSecret);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessTtlSeconds,
    };
  }
}
