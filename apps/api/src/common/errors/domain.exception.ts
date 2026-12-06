import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorCode } from '@thanhgaming/contracts';
import type { z } from 'zod';

export class DomainException extends HttpException {
  readonly code: ApiErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    code: ApiErrorCode,
    message: string,
    status: HttpStatus,
    details?: Record<string, unknown>,
  ) {
    super({ code, message, details }, status);
    this.code = code;
    this.details = details;
  }
}

export function parseWithSchema<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  payload: unknown,
  options?: { readonly missingPlayModeCode?: boolean },
): z.output<TSchema> {
  const result = schema.safeParse(payload);
  if (result.success) {
    return result.data;
  }

  if (
    options?.missingPlayModeCode &&
    (typeof payload !== 'object' ||
      payload === null ||
      !('playMode' in payload) ||
      (payload as Record<string, unknown>)['playMode'] === undefined ||
      (payload as Record<string, unknown>)['playMode'] === '')
  ) {
    throw new DomainException(
      'PLAY_MODE_REQUIRED',
      'Bắt buộc chọn loại hình chơi (playMode) trước khi tạo phòng.',
      HttpStatus.BAD_REQUEST,
    );
  }

  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : 'root';
    if (!(key in fieldErrors)) {
      fieldErrors[key] = issue.message;
    }
  }

  const firstMessage = result.error.issues[0]?.message ?? 'Dữ liệu đầu vào không hợp lệ.';
  throw new DomainException('VALIDATION_ERROR', firstMessage, HttpStatus.BAD_REQUEST, {
    fields: fieldErrors,
  });
}
