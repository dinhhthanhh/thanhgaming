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
import { DomainException } from '../errors/domain.exception.js';
import { getOrCreateRequestId, type RequestWithContext } from '../http/request-context.js';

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
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return 'PAYLOAD_TOO_LARGE';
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

interface BodyParserLikeError {
  readonly status?: number;
  readonly type?: string;
}

const PRISMA_CONNECTIVITY_ERROR_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017']);

function isDatabaseConnectivityError(exception: unknown): boolean {
  if (!(exception instanceof Error)) {
    return false;
  }
  if (exception.name === 'PrismaClientInitializationError') {
    return true;
  }
  const code = (exception as { readonly code?: unknown }).code;
  if (typeof code === 'string' && PRISMA_CONNECTIVITY_ERROR_CODES.has(code)) {
    return true;
  }
  return exception.message.includes("Can't reach database server");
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

    if (exception instanceof DomainException) {
      const envelope: ApiErrorEnvelope = {
        error: {
          code: exception.code,
          message: exception.message,
          ...(exception.details ? { details: exception.details } : {}),
          requestId,
        },
      };
      response.status(exception.getStatus()).json(envelope);
      return;
    }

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

      const body =
        typeof rawResponse === 'object' && rawResponse !== null
          ? (rawResponse as Record<string, unknown>)
          : undefined;

      const message = typeof body?.['message'] === 'string' ? body['message'] : exception.message;
      const code =
        typeof body?.['code'] === 'string'
          ? (body['code'] as ApiErrorCode)
          : mapStatusToErrorCode(status);

      response.status(status).json({
        error: { code, message, requestId },
      } satisfies ApiErrorEnvelope);
      return;
    }

    if (typeof exception === 'object' && exception !== null) {
      const parserErr = exception as BodyParserLikeError;
      if (parserErr.type === 'entity.parse.failed' || parserErr.status === 400) {
        response.status(HttpStatus.BAD_REQUEST).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Payload JSON không hợp lệ.',
            requestId,
          },
        } satisfies ApiErrorEnvelope);
        return;
      }
      if (parserErr.type === 'entity.too.large' || parserErr.status === 413) {
        response.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: 'Kích thước dữ liệu gửi lên vượt quá giới hạn cho phép.',
            requestId,
          },
        } satisfies ApiErrorEnvelope);
        return;
      }
    }

    if (isDatabaseConnectivityError(exception)) {
      this.logger.error(
        JSON.stringify({
          event: 'database_unavailable',
          requestId,
          method: request.method,
          path: request.originalUrl,
          errorName: exception instanceof Error ? exception.name : 'DatabaseError',
        }),
      );
      response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message:
            'Chưa kết nối được cơ sở dữ liệu (PostgreSQL/Supabase). Vui lòng kiểm tra cấu hình hoặc thử lại sau giây lát.',
          requestId,
        },
      } satisfies ApiErrorEnvelope);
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

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi hệ thống ngoài dự kiến.',
        requestId,
      },
    } satisfies ApiErrorEnvelope);
  }
}
