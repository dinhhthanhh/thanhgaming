import { z } from 'zod';
import { createApiSuccessEnvelopeSchema } from '../common/api-envelope.js';
import { PlatformRoleSchema, PlayModeSchema } from '../common/enums.js';

export function hasForbiddenTextChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return true;
    }
  }
  return false;
}

export function stripForbiddenTextChars(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 0x1f && code !== 0x7f && code !== 0x3c && code !== 0x3e) {
      out += value[i];
    }
  }
  return out;
}

/**
 * Sanitized display name: trims whitespace, collapses consecutive spaces,
 * enforces 1..32 chars, and rejects control characters or angle brackets (< >).
 */
export const DisplayNameSchema = z
  .string()
  .transform((val) => val.trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(1, 'Tên hiển thị không được để trống.')
      .max(32, 'Tên hiển thị tối đa 32 ký tự.')
      .refine((val) => !hasForbiddenTextChars(val), 'Tên hiển thị chứa ký tự không hợp lệ.'),
  );

export const AvatarUrlSchema = z
  .string()
  .trim()
  .url('URL ảnh đại diện không hợp lệ.')
  .max(512)
  .refine(
    (val) => val.startsWith('https://') || val.startsWith('http://'),
    'URL ảnh đại diện chỉ chấp nhận giao thức http/https.',
  );

export const PlayerIdentitySchema = z.object({
  id: z.string().uuid(),
  displayName: z.string().min(1).max(32),
  avatarUrl: z.string().url().nullable(),
  isGuest: z.boolean(),
  isBot: z.boolean().default(false),
  platformRoles: z.array(PlatformRoleSchema),
});
export type PlayerIdentity = z.infer<typeof PlayerIdentitySchema>;

export const MeResponseSchema = createApiSuccessEnvelopeSchema(PlayerIdentitySchema);
export type MeResponse = z.infer<typeof MeResponseSchema>;

export const UpdateProfileRequestSchema = z
  .object({
    displayName: DisplayNameSchema.optional(),
    avatarUrl: AvatarUrlSchema.nullable().optional(),
  })
  .refine((data) => data.displayName !== undefined || data.avatarUrl !== undefined, {
    message: 'Cần cung cấp ít nhất một trường cần cập nhật.',
  });
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const SessionRevokedResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({
    revoked: z.literal(true),
  }),
);
export type SessionRevokedResponse = z.infer<typeof SessionRevokedResponseSchema>;

export const SocketTokenResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({
    token: z.string().min(16),
    expiresInSeconds: z.number().int().positive(),
  }),
);
export type SocketTokenResponse = z.infer<typeof SocketTokenResponseSchema>;

export const RegisterAccountRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Địa chỉ email chưa đúng định dạng.')
    .max(254, 'Email tối đa 254 ký tự.'),
  password: z
    .string()
    .min(6, 'Mật khẩu cần ít nhất 6 ký tự.')
    .max(128, 'Mật khẩu tối đa 128 ký tự.'),
  displayName: DisplayNameSchema,
});
export type RegisterAccountRequest = z.infer<typeof RegisterAccountRequestSchema>;

export const RegisterAccountResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({
    registered: z.literal(true),
    email: z.string().email(),
    instantSignInReady: z.boolean(),
  }),
);
export type RegisterAccountResponse = z.infer<typeof RegisterAccountResponseSchema>;

export const PlayHistoryItemSchema = z.object({
  id: z.string().uuid(),
  gameKey: z.string(),
  gameName: z.string(),
  playMode: PlayModeSchema,
  roomName: z.string(),
  outcomeLabel: z.string(),
  isWin: z.boolean(),
  scoreValue: z.number().nullable(),
  opponentSummary: z.string().nullable(),
  playedAt: z.string().datetime(),
});
export type PlayHistoryItem = z.infer<typeof PlayHistoryItemSchema>;

export const PlayHistoryListResponseSchema = createApiSuccessEnvelopeSchema(
  z.array(PlayHistoryItemSchema),
);
export type PlayHistoryListResponse = z.infer<typeof PlayHistoryListResponseSchema>;
