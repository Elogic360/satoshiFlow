import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import type { CheckoutEventBus, CheckoutStreamEvent } from '../services/event-bus.js';
import type { PaymentRouter } from '../services/payment-router.js';

const KEEPALIVE_MS = 15_000;

export interface CheckoutEventsPluginOptions {
  paymentRouter: PaymentRouter;
  eventBus: CheckoutEventBus;
}

/**
 * Public hosted checkout SSE stream:
 * GET /v1/checkout/:token/events
 *
 * Emits verified state updates with periodic keepalive comments and
 * disconnect cleanup. No secrets or internal fields.
 */
export const checkoutEventsPlugin: FastifyPluginAsync<CheckoutEventsPluginOptions> = async (
  app,
  options,
) => {
  app.get('/v1/checkout/:token/events', async (request, reply) => {
    const { token } = request.params as { token: string };

    // Validate checkout exists (public read — token is the payment id).
    try {
      await options.paymentRouter.getPublicCheckout(token);
    } catch (error) {
      if (error instanceof SatoshiFlowError) {
        throw error;
      }
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Checkout not found' });
    }

    reply.hijack();
    const origin = request.headers.origin;
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...(origin
        ? {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Credentials': 'true',
            Vary: 'Origin',
          }
        : { 'Access-Control-Allow-Origin': '*' }),
    });

    const writeEvent = (event: CheckoutStreamEvent) => {
      reply.raw.write(`event: ${event.event}\n`);
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    writeEvent({
      event: 'CONNECTED',
      paymentId: token,
      status: 'CONNECTED',
      at: new Date().toISOString(),
    });

    const unsubscribe = await options.eventBus.subscribe(token, (event) => {
      try {
        writeEvent(event);
      } catch {
        // client gone
      }
    });

    const keepalive = setInterval(() => {
      try {
        reply.raw.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        clearInterval(keepalive);
      }
    }, KEEPALIVE_MS);

    const cleanup = () => {
      clearInterval(keepalive);
      unsubscribe();
      try {
        reply.raw.end();
      } catch {
        // already closed
      }
    };

    request.raw.on('close', cleanup);
    request.raw.on('error', cleanup);
  });
};

export function registerCheckoutRoutes(
  app: FastifyInstance,
  options: CheckoutEventsPluginOptions,
): void {
  app.get('/v1/checkout/:token', async (request) => {
    const { token } = request.params as { token: string };
    return options.paymentRouter.getPublicCheckout(token);
  });

  void app.register(checkoutEventsPlugin, options);
}
