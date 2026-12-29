import {
  type ApiErrorCode,
  ApiErrorEnvelopeSchema,
  type AssignableRoomRole,
  createApiSuccessEnvelopeSchema,
  type CreateRoomRequest,
  type CreateStageRequest,
  type GameCatalogItem,
  GameListResponseSchema,
  type JoinRoomRequest,
  JoinRoomResponseSchema,
  type MatchActionRequest,
  MatchActionResponseSchema,
  type MatchView,
  MeResponseSchema,
  MyActiveRoomResponseSchema,
  type PlayHistoryItem,
  PlayHistoryListResponseSchema,
  type PlayMode,
  type PlayerAttemptView,
  type PlayerIdentity,
  type PlayerStageSessionView,
  PlayerStageSessionResponseSchema,
  type PublicRoomListItem,
  PublicRoomsListResponseSchema,
  type ReadinessData,
  ReadinessResponseSchema,
  type RegisterAccountRequest,
  RegisterAccountResponseSchema,
  type RoomMemberPublic,
  RoomMemberMutationResponseSchema,
  RoomResponseSchema,
  type RoomSnapshot,
  RoomSnapshotResponseSchema,
  type RoomSummary,
  SeatChangeCancelResponseSchema,
  type SeatChangeRequestKind,
  type SeatChangeRequestPublic,
  SeatChangeRequestResponseSchema,
  SeatChangeRespondResponseSchema,
  SessionRevokedResponseSchema,
  SocketTokenResponseSchema,
  type StageBrief,
  type StageLeaderboardView,
  StageLeaderboardResponseSchema,
  StageMatchesResponseSchema,
  StageResponseSchema,
  StartAttemptResponseSchema,
  SubmitAttemptResponseSchema,
  type UpdateProfileRequest,
} from '@thanhgaming/contracts';
import { z } from 'zod';
import { recordServerNow } from './server-clock';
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

export async function fetchMyPlayHistory(
  signal?: AbortSignal,
): Promise<readonly PlayHistoryItem[]> {
  try {
    const envelope = await requestJson('/me/history', PlayHistoryListResponseSchema, { signal });
    return envelope.data;
  } catch {
    return [];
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

export async function registerHostAccount(input: RegisterAccountRequest): Promise<{
  readonly registered: true;
  readonly email: string;
  readonly instantSignInReady: boolean;
}> {
  const envelope = await requestJson('/sessions/register', RegisterAccountResponseSchema, {
    method: 'POST',
    body: input,
    skipAuthHeader: true,
  });
  return envelope.data;
}

export async function fetchSocketToken(): Promise<string> {
  const envelope = await requestJson('/sessions/socket-token', SocketTokenResponseSchema, {
    method: 'POST',
  });
  return envelope.data.token;
}

export async function fetchRoomSnapshot(
  roomId: string,
  signal?: AbortSignal,
): Promise<RoomSnapshot> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/snapshot`,
    RoomSnapshotResponseSchema,
    { signal },
  );
  recordServerNow(envelope.data.serverNow);
  return envelope.data;
}

export async function fetchMyActiveRoom(signal?: AbortSignal): Promise<RoomSummary | null> {
  try {
    const envelope = await requestJson('/rooms/my-active', MyActiveRoomResponseSchema, { signal });
    return envelope.data;
  } catch {
    return null;
  }
}

export async function fetchPublicRooms(
  playMode?: PlayMode,
  signal?: AbortSignal,
): Promise<readonly PublicRoomListItem[]> {
  const params = new URLSearchParams({ limit: '20' });
  if (playMode) {
    params.set('playMode', playMode);
  }
  const envelope = await requestJson(
    `/rooms/public?${params.toString()}`,
    PublicRoomsListResponseSchema,
    { signal, skipAuthHeader: true },
  );
  return envelope.data;
}

const BotRemovedResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({ removed: z.literal(true) }),
);

export async function addRoomBot(roomId: string, displayName?: string): Promise<RoomMemberPublic> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/bots`,
    RoomMemberMutationResponseSchema,
    { method: 'POST', body: displayName ? { displayName } : {} },
  );
  return envelope.data;
}

export async function removeRoomBot(roomId: string, botPlayerId: string): Promise<void> {
  await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/bots/${encodeURIComponent(botPlayerId)}`,
    BotRemovedResponseSchema,
    { method: 'DELETE' },
  );
}

export async function setRoomReadyHttp(roomId: string, ready: boolean): Promise<RoomMemberPublic> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/ready`,
    RoomMemberMutationResponseSchema,
    { method: 'POST', body: { ready } },
  );
  return envelope.data;
}

export async function createRoomSeatRequest(
  roomId: string,
  targetPlayerId: string,
  kind: SeatChangeRequestKind,
): Promise<SeatChangeRequestPublic> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/seat-requests`,
    SeatChangeRequestResponseSchema,
    { method: 'POST', body: { targetPlayerId, kind } },
  );
  return envelope.data;
}

export async function respondRoomSeatRequest(
  roomId: string,
  requestId: string,
  decision: 'accept' | 'decline',
): Promise<{
  readonly requestId: string;
  readonly decision: 'accept' | 'decline';
  readonly updatedMembers: readonly RoomMemberPublic[];
}> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/seat-requests/${encodeURIComponent(requestId)}/respond`,
    SeatChangeRespondResponseSchema,
    { method: 'POST', body: { decision } },
  );
  return envelope.data;
}

export async function cancelRoomSeatRequest(roomId: string, requestId: string): Promise<void> {
  await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/seat-requests/${encodeURIComponent(requestId)}`,
    SeatChangeCancelResponseSchema,
    { method: 'DELETE' },
  );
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
  readonly autoSeatedAsSpectator: boolean;
}> {
  const envelope = await requestJson('/rooms/join', JoinRoomResponseSchema, {
    method: 'POST',
    body: input,
  });
  return envelope.data;
}

export async function switchRoomSeat(
  roomId: string,
  seat: 'player' | 'spectator',
): Promise<RoomMemberPublic> {
  const envelope = await requestJson(
    `/rooms/${encodeURIComponent(roomId)}/seat`,
    RoomMemberMutationResponseSchema,
    { method: 'POST', body: { seat } },
  );
  return envelope.data;
}

const RematchResponseSchema = createApiSuccessEnvelopeSchema(z.object({ reset: z.literal(true) }));

export async function rematchRoom(roomId: string): Promise<void> {
  await requestJson(`/rooms/${encodeURIComponent(roomId)}/rematch`, RematchResponseSchema, {
    method: 'POST',
    body: {},
  });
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

export async function createTournamentStage(
  tournamentId: string,
  input: CreateStageRequest,
): Promise<StageBrief> {
  const envelope = await requestJson(
    `/tournaments/${encodeURIComponent(tournamentId)}/stages`,
    StageResponseSchema,
    { method: 'POST', body: input },
  );
  return envelope.data;
}

const StageRemovedResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({ removed: z.literal(true) }),
);

export async function deleteTournamentStage(tournamentId: string, stageId: string): Promise<void> {
  await requestJson(
    `/tournaments/${encodeURIComponent(tournamentId)}/stages/${encodeURIComponent(stageId)}`,
    StageRemovedResponseSchema,
    { method: 'DELETE' },
  );
}

export async function startStage(stageId: string, countdownSeconds = 3): Promise<StageBrief> {
  const envelope = await requestJson(
    `/stages/${encodeURIComponent(stageId)}/start`,
    StageResponseSchema,
    { method: 'POST', body: { countdownSeconds } },
  );
  return envelope.data;
}

export async function finalizeStage(stageId: string): Promise<StageBrief> {
  const envelope = await requestJson(
    `/stages/${encodeURIComponent(stageId)}/finalize`,
    StageResponseSchema,
    { method: 'POST', body: {} },
  );
  return envelope.data;
}

export async function fetchStageMatches(
  stageId: string,
  signal?: AbortSignal,
): Promise<readonly MatchView[]> {
  const envelope = await requestJson(
    `/stages/${encodeURIComponent(stageId)}/matches`,
    StageMatchesResponseSchema,
    { signal },
  );
  if (envelope.data[0]?.serverNow) {
    recordServerNow(envelope.data[0].serverNow);
  }
  return envelope.data;
}

export async function submitMatchActionHttp(
  matchId: string,
  input: MatchActionRequest,
): Promise<MatchView> {
  const envelope = await requestJson(
    `/matches/${encodeURIComponent(matchId)}/actions`,
    MatchActionResponseSchema,
    { method: 'POST', body: input },
  );
  return envelope.data;
}

export async function fetchMyStageSession(
  stageId: string,
  signal?: AbortSignal,
): Promise<PlayerStageSessionView> {
  const envelope = await requestJson(
    `/stages/${encodeURIComponent(stageId)}/my-session`,
    PlayerStageSessionResponseSchema,
    { signal },
  );
  recordServerNow(envelope.data.serverNow);
  return envelope.data;
}

export async function startStageAttempt(
  stageId: string,
  idempotencyKey: string,
): Promise<{
  readonly session: PlayerStageSessionView;
  readonly activeAttempt: PlayerAttemptView;
}> {
  const envelope = await requestJson(
    `/stages/${encodeURIComponent(stageId)}/attempts`,
    StartAttemptResponseSchema,
    { method: 'POST', body: { idempotencyKey } },
  );
  return envelope.data;
}

export async function submitStageAttempt(
  attemptId: string,
  idempotencyKey: string,
  submission: Record<string, unknown>,
): Promise<PlayerAttemptView> {
  const envelope = await requestJson(
    `/attempts/${encodeURIComponent(attemptId)}/submit`,
    SubmitAttemptResponseSchema,
    { method: 'POST', body: { idempotencyKey, submission } },
  );
  return envelope.data;
}

export async function fetchStageLeaderboard(
  stageId: string,
  signal?: AbortSignal,
): Promise<StageLeaderboardView> {
  const envelope = await requestJson(
    `/stages/${encodeURIComponent(stageId)}/leaderboard`,
    StageLeaderboardResponseSchema,
    { signal },
  );
  return envelope.data;
}
