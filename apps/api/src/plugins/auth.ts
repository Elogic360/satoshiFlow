import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import type { ApiKeyScope } from '@satoshiflow/validation';
import type { ApiKeyService } from '../services/api-keys.js';
import type { AuthContext, AuthService } from '../services/auth.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }

  interface FastifyInstance {
    authenticate: (request: FastifyRequest) => Promise<AuthContext>;
    requireScope: (scope: ApiKeyScope) => (request: FastifyRequest) => Promise<void>;
  }
}

export interface AuthPluginOptions {
  authService: AuthService;
  apiKeyService: ApiKeyService;
}

const authPluginImpl: FastifyPluginAsync<AuthPluginOptions> = async (app, options) => {
  async function resolveAuth(request: FastifyRequest): Promise<AuthContext> {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new SatoshiFlowError({
        code: 'UNAUTHORIZED',
        message: 'Missing Bearer token',
      });
    }
    const token = header.slice('Bearer '.length).trim();
    if (token.startsWith('sf_test_') || token.startsWith('sf_live_')) {
      const auth = await options.apiKeyService.authenticate(token);
      request.auth = auth;
      return auth;
    }
    const auth = await options.authService.verifyAccessToken(token);
    request.auth = auth;
    return auth;
  }

  app.decorate('authenticate', resolveAuth);

  // Populate auth early so idempotency middleware can scope by merchant.
  app.addHook('preHandler', async (request) => {
    if (request.headers.authorization?.startsWith('Bearer ') && !request.auth) {
      try {
        await resolveAuth(request);
      } catch {
        // Route-level authenticate will surface the error when required.
      }
    }
  });

  app.decorate('requireScope', (scope: ApiKeyScope) => {
    return async (request: FastifyRequest): Promise<void> => {
      const auth = request.auth ?? (await app.authenticate(request));
      options.authService.assertScope(auth, scope);
    };
  });
};

export const authPlugin = fp(authPluginImpl, {
  name: 'satoshiflow-auth',
});
