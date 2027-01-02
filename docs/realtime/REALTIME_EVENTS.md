# Realtime Contract — Socket.IO (v1.1 mode-aware)

The room has one immutable `playMode`: `head_to_head`, `elimination` or `score_attack`. Do not route every game through `game:attempt:submit`. `head_to_head` uses match actions and authoritative state; elimination uses completion proof; score_attack uses timed score attempts.

## 1. Kết nối

- Socket.IO path mặc định `/socket.io` (có thể cấu hình qua reverse proxy).
- Transport: ưu tiên WebSocket; fallback polling có thể bật tùy deployment.
- Namespace MVP: `/` (không cần nhiều namespace ban đầu).
- Client handshake gửi access token trong `auth.token`; backend verify JWT/guest token trước khi cho subscribe.
- Không tin `playerId`, `role` hoặc `roomId` do client tự khai để cấp quyền. Server lấy identity từ token và membership DB.
- Sau khi kết nối, client phải gửi `room:subscribe` với `roomCode` hoặc `roomId`; server kiểm tra room membership và trả snapshot.

## 2. Quy tắc event

- Tất cả event payload có `requestId` hoặc `commandId` khi là command.
- Tất cả command cần ack callback với `{ ok, data?, error? }`.
- `commandId` dùng để idempotency cho lệnh quan trọng.
- Server broadcast chỉ sau khi state change được commit.
- Client reconnect phải gọi REST snapshot hoặc chờ `room:snapshot`; không dựa vào event history như nguồn authoritative.
- Event payload nhỏ; không broadcast raw game asset hoặc toàn bộ lịch sử.

## 3. Client → Server events

| Event | Payload lõi | Permission | Xử lý |
|---|---|---|---|
| `room:subscribe` | `{ roomCode }` | Member hoặc spectator được phép | Join socket channel và trả snapshot |
| `room:unsubscribe` | `{ roomId }` | Đã subscribe | Leave channel |
| `presence:ping` | `{ clientTime? }` | Connected member | Refresh ephemeral heartbeat; không ghi DB mỗi ping |
| `player:ready:set` | `{ roomId, ready }` | Player | Cập nhật ready state |
| `host:command` | `{ roomId, commandId, action, payload }` | Host/Co-host/Referee theo action | Validate role/state rồi chạy action |
| `game:attempt:start` | `{ stageId, commandId }` | Player đã được stage participant | Tạo/start attempt hoặc trả attempt hiện có |
| `game:attempt:submit` | `{ attemptId, idempotencyKey, submission }` | Player sở hữu attempt | Validate schema/deadline/game rules, persist result |
| `match:confirm-ready` | `{ matchId, ready }` | Player thuộc match | Ghi trạng thái ready cho match |
| `match:action` | `{ matchId, idempotencyKey, expectedStateVersion, action }` | Player thuộc match, đúng actor/turn | Validate action theo luật và commit authoritative state; reject stale/out-of-turn action |
| `room:reaction` | `{ roomId, code }` | Active room member (rate limit 3 / 6s) | Broadcast quick emoji/phrase reaction (`laugh`, `fire`, `shock`, `clap`, `hurry`, `no_boom`, `gg`) |

`host:command.action` whitelist ban đầu:
- `OPEN_REGISTRATION`
- `CLOSE_REGISTRATION`
- `START_STAGE`
- `PAUSE_STAGE` (chỉ khi pause được bật)
- `RESUME_STAGE`
- `FINALIZE_STAGE`
- `CANCEL_STAGE`
- `KICK_MEMBER`
- `BAN_MEMBER`
- `PROMOTE_REFEREE`

Không chấp nhận tên action bất kỳ hoặc SQL-like payload.

## 4. Server → Client events

| Event | Payload lõi | Ý nghĩa |
|---|---|---|
| `room:snapshot` | room, members, pendingSeatRequests, tournament summary, current stage, serverNow | Snapshot authoritative sau subscribe/reconnect |
| `room:member:joined` | public member profile + role/status | Thành viên mới |
| `room:member:updated` | public member state | Ready/role/status thay đổi |
| `room:member:left` | playerId, reason | Thành viên rời phòng |
| `room:seat_requests:updated` | `{ roomId, requests }` | Ephemeral consent seat-swap / move-to-spectator pending requests updated |
| `room:presence` | playerId, onlineStatus, lastSeenAt | Presence update; có thể batch |
| `tournament:updated` | tournament summary + status | Trạng thái giải đấu |
| `stage:countdown` | stageId, scheduledStartAt, serverNow | Đếm ngược theo server time |
| `stage:started` | stageId, startedAt, deadlineAt, gameVersion | Vòng bắt đầu |
| `game:session:ready` | sessionId, attemptId, publicConfig, seed/publicSeed, deadlineAt | Game session cho người chơi đích |
| `game:attempt:accepted` | attemptId, status, provisionalMetrics? | Submission được nhận |
| `game:attempt:rejected` | attemptId, code, message | Submission không hợp lệ |
| `leaderboard:snapshot` | stageId, version, rows, totalCount, updatedAt | Snapshot leaderboard; có pagination/partial rows |
| `stage:paused` | stageId, pausedAt, remainingMs | Vòng tạm dừng |
| `stage:resumed` | stageId, resumedAt, deadlineAt | Vòng tiếp tục |
| `stage:completed` | stageId, resultSummary, qualifiedCount, nextStageId? | Vòng đã finalize |
| `match:updated` | match public summary | Match state/winner change |
| `stage:countdown` | `{ stageId, scheduledStartAt, serverNow }` | Room members | Synchronized 3-2-1 countdown overlay anchored to `serverNow` |
| `match:state` | `{ matchId, stateVersion, publicState, turnDeadlineAt, serverNow }` | Room members & spectators | Scrubbed authoritative match state (never leaks private hands/decks) |
| `match:private-state` | `{ matchId, stateVersion, myPrivateState }` | Private channel `player:{playerId}` ONLY | Delivers hidden hands, playable hints, and Mèo Nổ peeked top-3 cards exclusively to the owning seat |
| `room:reaction` | `{ id, roomId, playerId, displayName, code, sentAt }` | Room members | Ephemeral floating reaction bubble |
| `match:turn:changed` | `{ matchId, activePlayerId, deadlineAt, stateVersion }` | Turn-based games | Next actor and turn deadline |
| `match:action:rejected` | `{ matchId, code, message, expectedStateVersion }` | Requesting player | Action rejected; client must sync snapshot |
| `match:completed` | `{ matchId, outcome, winnerSideNo, completedAt }` | Match members/spectators filtered | Final authoritative outcome |
| `room:error` | code, message, requestId? | Lỗi nghiệp vụ cho client |

## 5. Host commands

Ví dụ payload:

```json
{
  "roomId": "uuid",
  "commandId": "uuid",
  "action": "START_STAGE",
  "payload": { "stageId": "uuid", "countdownSeconds": 10 }
}
```

Ack thành công:

```json
{
  "ok": true,
  "data": {
    "stageId": "uuid",
    "status": "COUNTDOWN",
    "scheduledStartAt": "2026-12-06T08:00:10.000Z"
  }
}
```

Ack lỗi:

```json
{
  "ok": false,
  "error": {
    "code": "STAGE_INVALID_STATE",
    "message": "Stage không ở trạng thái có thể bắt đầu.",
    "requestId": "uuid"
  }
}
```

## 6. Room isolation

- Socket room channel name phải là internal opaque ID, ví dụ `room:{uuid}`, không chỉ dựa vào mã phòng public.
- Khi subscribe, server kiểm tra membership và room visibility/password policy trước khi join channel.
- Spectator chỉ nhận events đã lọc; không nhận secret session payload của Player.
- `game:session:ready` gửi theo socket của đúng player hoặc private channel `player:{uuid}`, không broadcast seed/answer key của người khác.
- Admin monitor cần channel/quyền riêng và audit.

## 7. Backpressure và event frequency

- Presence heartbeat khoảng 25–30 giây.
- Leaderboard provisional chỉ update theo batch/debounce hoặc mỗi vài giây; final leaderboard gửi sau finalize.
- Không gửi position/mouse movement cho mini game solo.
- Có giới hạn event/second per socket và payload size.
- Khi client chậm, ưu tiên snapshot mới nhất thay vì queue vô hạn event cũ.

## 8. Reconnect

1. Socket disconnected; client hiển thị reconnecting.
2. Client reconnect với token còn hiệu lực.
3. Backend re-authenticate và reconnect vào room channel sau authorization.
4. Server gửi snapshot mới nhất.
5. Client so sánh `stageId`, `stageVersion`, `attemptStatus`; nếu attempt đã submit thì không cho submit lại với key mới.
6. Nếu token hết hạn, client refresh Supabase session hoặc tạo guest recovery session.
7. Nếu grace period đã hết, server trả trạng thái DNF/forfeit theo rule, không dựa trên client.

## 9. Error codes

- `AUTH_REQUIRED`
- `AUTH_TOKEN_INVALID`
- `ROOM_NOT_FOUND`
- `ROOM_ACCESS_DENIED`
- `ROOM_FULL`
- `ROOM_PASSWORD_INVALID`
- `MEMBER_NOT_FOUND`
- `ROLE_FORBIDDEN`
- `STAGE_NOT_FOUND`
- `STAGE_INVALID_STATE`
- `STAGE_CONFIG_LOCKED`
- `ATTEMPT_NOT_FOUND`
- `ATTEMPT_ALREADY_SUBMITTED`
- `SUBMISSION_TOO_LATE`
- `SUBMISSION_INVALID`
- `RATE_LIMITED`
- `IDEMPOTENCY_CONFLICT`
- `INTERNAL_ERROR`


## 10. Mode-specific event flow

### `head_to_head`

1. Client subscribes to match and receives `match:snapshot`/filtered `match:state`.
2. On player input, client emits `match:action` with `idempotencyKey` and `expectedStateVersion`.
3. Server authenticates the player, checks match membership, current turn, timeout and game adapter rules.
4. Server commits accepted action + new state version + action log atomically, then broadcasts `match:state` and optional `match:turn:changed`.
5. Invalid actions receive `match:action:rejected`; stale clients must fetch the latest snapshot.
6. Server determines win/draw/forfeit; never accept client-supplied winner or final board as authoritative.

For `submit_guess`, other players may have answered since the client’s last snapshot. The server accepts versions from the start of the current drawing phase through its latest version, up to the turn deadline.

Match side numbers follow the REST snapshot (1 through 10, subject to each game’s limit). Hidden information must be filtered per recipient. For example, UNO hand cards, Mèo Nổ hands/peeks, or Draw & Guess secret words/close-guess notices must not be broadcast in a public room event.

### Ephemeral Drawing Events (`draw-and-guess`)

- `match:draw:command` (Client → Server → Room, RAM-only buffer, never stored on disk): `{ matchId, turnIndex, command }` where `command` is `stroke` (`0..1000` normalized coordinates), `fill`, `undo`, or `clear`. Rate-limited to `80 / 10s` per player and authorized strictly to the current turn's `drawerSide`.
- `match:draw:sync` (Client → Server ACK): `{ matchId }` returns `{ matchId, turnIndex, commands }` from the server's ephemeral RAM buffer for late joiners / reconnects.
- `match:draw:cleared` (Server → Room): `{ matchId }` broadcast when advancing to a new turn or completing the match.

### `elimination`

Use `game:attempt:start` and `game:attempt:submit`; session payload contains only public challenge data and a server-issued challenge identifier/seed. A game adapter validates completion proof and produces normalized completion metrics.

### `score_attack`

Use timed attempts. Client submits score/telemetry before server deadline; ScoreEngine validates and aggregates attempts according to stage policy (`best`, `sum`, `average`). Broadcast leaderboard snapshots in batches, not on every score event.
