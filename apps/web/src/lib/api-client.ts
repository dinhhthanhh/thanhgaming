import {
  type ApiErrorCode,
  ApiErrorEnvelopeSchema,
  type AssignableRoomRole,
  type CreateRoomRequest,
  type GameCatalogItem,
  GameListResponseSchema,
  type JoinRoomRequest,
  JoinRoomResponseSchema,
  LivenessResponseSchema,
  MeResponseSchema,
  type PlayMode,
  type PlayerIdentity,
  type ReadinessData,
  ReadinessResponseSchema,
  type RoomMemberPublic,
  RoomMemberMutationResponseSchema,
  RoomMembersPageResponseSchema,
  RoomResponseSchema,
  type RoomSummary,
  SessionRevokedResponseSchema,
  type UpdateProfileRequest,
} from '@thanhgaming/contracts';
import type { z } from 'zod';
import { getAccessToken } from './supabase-auth';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly requestId: string | undefined;
  readonly details: Record<string, unknown> | undefined;

  constructor(params: {
    status: number;
    code: ApiErrorCode;
    message: string;
    requestId?: string;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.details = params.details;
  }
}

interface ApiRequestOptions {
  readonly method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  readonly body?: unknown;
  readonly signal?: AbortSignal;
  readonly skipAuthHeader?: boolean;
}

async function requestJson<TSchema extends z.ZodTypeAny>(
  path: string,
  schema: TSchema,
  options: ApiRequestOptions = {},
): Promise<z.infer<TSchema>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (!options.skipAuthHeader) {
    const token = await getAccessToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: 'include',
      cache: 'no-store',
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiClientError({
      status: 0,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Không thể kết nối tới máy chủ API. Vui lòng kiểm tra mạng và thử lại.',
    });
  }

  const contentType = response.headers.get('content-type') ?? '';
  const payload: unknown = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    const parsedErr = ApiErrorEnvelopeSchema.safeParse(payload);
    if (parsedErr.success) {
      throw new ApiClientError({
        status: response.status,
        code: parsedErr.data.error.code,
        message: parsedErr.data.error.message,
        requestId: parsedErr.data.error.requestId,
        details: parsedErr.data.error.details,
      });
    }
    throw new ApiClientError({
      status: response.status,
      code: response.status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR',
      message: `Máy chủ phản hồi mã lỗi HTTP ${response.status}.`,
    });
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiClientError({
      status: response.status,
      code: 'INTERNAL_ERROR',
      message: 'Phản hồi từ máy chủ không khớp hợp đồng dữ liệu.',
    });
  }

  return parsed.data;
}

export async function fetchReadiness(signal?: AbortSignal): Promise<{
  readonly ok: boolean;
  readonly httpStatus: number;
  readonly data: ReadinessData | null;
  readonly requestId: string | null;
}> {
  const response = await fetch('/api/v1/health/ready', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  });
  const payload: unknown = await response.json().catch(() => null);
  const parsed = ReadinessResponseSchema.safeParse(payload);
  return {
    ok: response.ok && parsed.success && parsed.data.data.status === 'ready',
    httpStatus: response.status,
    data: parsed.success ? parsed.data.data : null,
    requestId: parsed.success ? parsed.data.meta.requestId : null,
  };
}

export async function fetchLiveness(signal?: AbortSignal) {
  const envelope = await requestJson('/health/live', LivenessResponseSchema, {
    signal,
    skipAuthHeader: true,
  });
  return envelope.data;
}

export async function fetchMe(signal?: AbortSignal): Promise<PlayerIdentity | null> {
  try {
    const envelope = await requestJson('/me', MeResponseSchema, { signal });
    return envelope.data;
  } catch (err) {
    if (err instanceof ApiClientError && (err.status === 401 || err.code === 'AUTH_REQUIRED')) {
      return null;
    }
    throw err;
  }
}

export async function updateMyProfile(input: UpdateProfileRequest): Promise<PlayerIdentity> {
  const envelope = await requestJson('/me', MeResponseSchema, {
    method: 'PATCH',
    body: input,
  });
  return envelope.data;
}

export async function revokeCurrentSession(): Promise<void> {
  await requestJson('/sessions/current', SessionRevokedResponseSchema, {
    method: 'DELETE',
    skipAuthHeader: true,
  });
}

export async function fetchCompatibleGames(
  playMode: PlayMode,
  cursor?: string,
  signal?: AbortSignal,
): Promise<{
  readonly items: readonly GameCatalogItem[];
  readonly nextCursor: string | null;
}> {
  const params = new URLSearchParams({ playMode, limit: '20' });
  if (cursor) {
    params.set('cursor', cursor);
  }
  const envelope = await requestJson(`/games?${params.toString()}`, GameListResponseSchema, {
    signal,
    skipAuthHeader: true,
  });
  return { items: envelope.data, nextCursor: envelope.nextCursor };
}

export async function createRoom(input: CreateRoomRequest): Promise<RoomSummary> {
  const envelope = await requestJson('/rooms', RoomResponseSchema, {
    method: 'POST',
    body: input,
  });
  return envelope.data;
}

export async function joinRoom(input: JoinRoomRequest): Promise<{
  readonly room: RoomSummary;
  readonly player: PlayerIdentity;
  readonly membership: RoomMemberPublic;
}> {
  const envelope = await requestJson('/rooms/join', JoinRoomResponseSchema, {
    method: 'POST',
    body: input,
  });
  return envelope.data;
}

export async function fetchRoom(roomId: string, signal?: AbortSignal): Promise<RoomSummary> {
  const envelope = await requestJson(`/rooms/${encodeURIComponent(roomId)}`, RoomResponseSchema, {
    signal,
  });
  return envelope.data;
}

export async function fetchRoomMembers(
  roomId: string,
  cursor?: string,
  signal?: AbortSignal,
): Promise<{
  readonly items: readonly RoomMemberPublic[];
  readonly nextCursor: string | null;
}> {
  const params = new URLSearchParams({ limit: '50' });
  if (cursor) {
    params.set('cursor', cursor);
  }
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/members?${params.toString()}`,
    RoomMembersPageResponseSchema,
    { signal },
  );
  return { items: envelope.data, nextCursor: envelope.nextCursor };
}

export async function leaveRoom(roomId: string): Promise<RoomMemberPublic> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/leave`,
    RoomMemberMutationResponseSchema,
    { method: 'POST' },
  );
  return envelope.data;
}

export async function closeRoom(roomId: string, reason?: string): Promise<RoomSummary> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/close`,
    RoomResponseSchema,
    { method: 'POST', body: reason ? { reason } : {} },
  );
  return envelope.data;
}

export async function kickRoomMember(
  roomId: string,
  playerId: string,
  reason?: string,
): Promise<RoomMemberPublic> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(playerId)}/kick`,
    RoomMemberMutationResponseSchema,
    { method: 'POST', body: reason ? { reason } : {} },
  );
  return envelope.data;
}

export async function banRoomMember(
  roomId: string,
  playerId: string,
  reason?: string,
): Promise<RoomMemberPublic> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(playerId)}/ban`,
    RoomMemberMutationResponseSchema,
    { method: 'POST', body: reason ? { reason } : {} },
  );
  return envelope.data;
}

export async function updateRoomMemberRole(
  roomId: string,
  playerId: string,
  role: AssignableRoomRole,
): Promise<RoomMemberPublic> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(playerId)}/role`,
    RoomMemberMutationResponseSchema,
    { method: 'PATCH', body: { role } },
  );
  return envelope.data;
}
