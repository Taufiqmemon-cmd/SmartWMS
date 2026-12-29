import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

type CorrelatedRequest = Request & { requestId?: string; route?: { path?: string } };
const logger = new Logger('RequestCorrelation');
const requestIdPattern = /^[A-Za-z0-9._-]{8,80}$/;

export function requestCorrelationMiddleware(request: Request, response: Response, next: NextFunction) {
  const req = request as CorrelatedRequest;
  const suppliedId = request.header('x-request-id');
  const requestId = suppliedId && requestIdPattern.test(suppliedId) ? suppliedId : randomUUID();
  req.requestId = requestId;
  response.setHeader('x-request-id', requestId);
  const startedAt = Date.now();

  response.once('finish', () => {
    logger.log(JSON.stringify({
      event: 'http.request.completed',
      requestId,
      method: request.method,
      route: req.route?.path ?? 'unmatched',
      statusCode: response.statusCode,
      durationMs: Date.now() - startedAt,
    }));
  });

  next();
}
