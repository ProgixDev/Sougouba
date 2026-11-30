import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  /**
   * What went wrong, for a client to act on rather than read — `out_of_stock`
   * — when the exception was thrown with one (`{ message, code, details }`).
   * `message` stays the English sentence for logs and anyone without a case
   * for the code.
   */
  code?: string;
  details?: Record<string, unknown>;
  path: string;
  timestamp: string;
}

/**
 * One JSON shape for every error the API returns, whether it's a thrown
 * `HttpException` (validation, not-found, forbidden) or something
 * unexpected — a caller should never have to branch on response shape by
 * status code.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();

    const isHttp = exception instanceof HttpException;
    const status = isHttp ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const response = isHttp ? exception.getResponse() : undefined;
    const message =
      typeof response === 'object' && response !== null && 'message' in response
        ? (response as { message: string | string[] }).message
        : isHttp
          ? exception.message
          : 'Internal server error';

    if (!isHttp) {
      // Never leak an unexpected error's real message to the client — but log it in full.
      this.logger.error(exception instanceof Error ? exception.stack : exception);
    }

    const extra = typeof response === 'object' && response !== null ? (response as Record<string, unknown>) : {};
    const body: ErrorBody = {
      statusCode: status,
      error: HttpStatus[status] ?? 'Error',
      message,
      ...(typeof extra.code === 'string' ? { code: extra.code } : {}),
      ...(typeof extra.details === 'object' && extra.details !== null
        ? { details: extra.details as Record<string, unknown> }
        : {}),
      path: request.url,
      timestamp: new Date().toISOString(),
    };

    reply.status(status).send(body);
  }
}
