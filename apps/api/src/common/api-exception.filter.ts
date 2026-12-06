import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiErrorCode, ApiErrorEnvelope } from '@thanhgaming/contracts';
import type { Response } from 'express';
import { getOrCreateRequestId, type RequestWithContext } from './request-id.js';

function mapStatusToErrorCode(status: number): ApiErrorCode {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return 'VALIDATION_ERROR';
    case HttpStatus.UNAUTHORIZED:
      return 'AUTH_REQUIRED';
    case HttpStatus.FORBIDDEN:
      return 'ROLE_FORBIDDEN';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'STAGE_INVALID_STATE';
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return 'SUBMISSION_INVALID';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'RATE_LIMITED';
    case HttpStatus.SERVICE_UNAVAILABLE:
      return 'SERVICE_UNAVAILABLE';
    default:
      return 'INTERNAL_ERROR';
  }
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithContext>();
    const response = ctx.getResponse<Response>();
    const requestId = getOrCreateRequestId(request);

    response.setHeader('x-request-id', requestId);

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const rawResponse = exception.getResponse();

      if (
        typeof rawResponse === 'object' &&
        rawResponse !== null &&
        'data' in rawResponse &&
        'meta' in rawResponse
      ) {
        response.status(status).json(rawResponse);
        return;
      }

      let message = exception.message;
      let code: ApiErrorCode = mapStatusToErrorCode(status);
      let details: Record<string, unknown> | undefined;

      if (typeof rawResponse === 'object' && rawResponse !== null) {
        const body = rawResponse as Record<string, unknown>;
        if (typeof body['message'] === 'string') {
          message = body['message'];
        } else if (Array.isArray(body['message'])) {
          message = 'Dữ liệu đầu vào không hợp lệ.';
          details = { issues: body['message'] };
        }
        if (typeof body['code'] === 'string') {
          code = body['code'] as ApiErrorCode;
        }
        if (
          typeof body['details'] === 'object' &&
          body['details'] !== null &&
          !Array.isArray(body['details'])
        ) {
          details = body['details'] as Record<string, unknown>;
        }
      }

      const envelope: ApiErrorEnvelope = {
        error: {
          code,
          message,
          ...(details ? { details } : {}),
          requestId,
        },
      };

      response.status(status).json(envelope);
      return;
    }

    this.logger.error(
      JSON.stringify({
        event: 'unhandled_exception',
        requestId,
        method: request.method,
        path: request.originalUrl,
        errorName: exception instanceof Error ? exception.name : 'UnknownError',
      }),
    );

    const fallbackEnvelope: ApiErrorEnvelope = {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi hệ thống ngoài dự kiến.',
        requestId,
      },
    };

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(fallbackEnvelope);
  }
}
