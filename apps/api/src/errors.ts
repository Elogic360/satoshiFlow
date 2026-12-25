import { SatoshiFlowError } from '@satoshiflow/contracts';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

export function sendError(
  reply: FastifyReply,
  request: FastifyRequest,
  error: unknown,
): FastifyReply {
  if (error instanceof SatoshiFlowError) {
    for (const [header, value] of Object.entries(error.headers)) {
      void reply.header(header, value);
    }
    return reply.status(error.statusCode).send({
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
        request_id: request.id,
      },
    });
  }

  if (error instanceof ZodError) {
    return reply.status(400).send({
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'Request validation failed',
        details: { issues: error.issues },
        request_id: request.id,
      },
    });
  }

  const fastifyError = error as FastifyError;
  if (fastifyError?.statusCode && fastifyError.statusCode < 500) {
    return reply.status(fastifyError.statusCode).send({
      error: {
        code: fastifyError.code ?? 'INVALID_ARGUMENT',
        message: fastifyError.message,
        request_id: request.id,
      },
    });
  }

  request.log.error({ err: error }, 'Unhandled error');
  return reply.status(500).send({
    error: {
      code: 'INTERNAL',
      message: 'Internal server error',
      request_id: request.id,
    },
  });
}
