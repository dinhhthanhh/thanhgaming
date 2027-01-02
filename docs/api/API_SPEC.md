# REST API Contract — Mode-first flow (v1.1)

## 1. Canonical domain enums

- `playMode`: `head_to_head | elimination | score_attack` — selected before room creation.
- `participantFormat`: `solo | one_vs_one | two_vs_two | free_for_all | team_vs_team` — selected after game selection, only from formats declared by that game.
- `stageType`: `head_to_head_bracket | completion_elimination | score_leaderboard` — derived/validated from playMode and game capability.

**MVP invariant:** `rooms.play_mode = tournaments.play_mode = tournament_stages.play_mode`. A room/tournament cannot mix play modes. The API must reject a stage whose game version does not support the room playMode or selected participantFormat. Mixed-mode finals are P2.

## 2. Create-room wizard API sequence

1. `GET /play-modes` returns the three supported modes, descriptions and creation hints.
2. Host selects a mode in the UI.
3. `GET /games?playMode=head_to_head` (or `elimination` / `score_attack`) returns only published compatible game versions and their supported formats/player limits/execution model.
4. Host chooses one game or multiple stage games of the same playMode and configures game-specific rules.
5. `POST /rooms` includes `playMode` and room policy. Backend creates the room and its draft tournament.
6. `POST /tournaments/:id/stages` creates each stage; backend derives/checks playMode from the tournament and validates gameVersion/participantFormat/config.
7. `POST /tournaments/:id/validate` returns field-level errors and projected advancement counts before registration opens.

## 3. Core routes

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/play-modes` | Public | Three creation modes and metadata |
| GET | `/games?playMode=...` | Public | Filtered game catalog (with dynamic `uiConfigFields`) |
| GET | `/rooms/public?playMode=...` | Public | Discover active public rooms for 1-click joining (includes `ownerPlayerId`) |
| GET | `/rooms/my-active` | Optional Auth | Returns the viewer's single active hosted `RoomSummary | null` |
| GET | `/me/history` | Account/Guest | Recent 10 match summaries (logged-in accounts only; empty for guests) |
| POST | `/sessions/register` | Public (rate-limited) | Register confirmed account via Supabase Auth |
| POST | `/sessions/socket-token` | Guest/account | Issue short-lived WebSocket handshake ticket |
| POST | `/rooms` | Guest/account | Create room + draft tournament + optional `initialStages` atomically (max 1 active room per host; returns `409 ROOM_HOST_LIMIT_EXCEEDED` unless `replaceExisting: true`; `maxPlayers` optional ceiling derived from game manifest; `isBracket`, `turnDurationSeconds`) |
| POST | `/rooms/join` | Guest/account | Join room; auto-seats overflow/latecomers as `spectator` in `head_to_head` (`autoSeatedAsSpectator: true`) |
| POST | `/rooms/:id/bots` | Host/Co-host | Add an AI Bot seat to an open `head_to_head` room slot |
| DELETE | `/rooms/:id/bots/:botPlayerId` | Host/Co-host | Remove an AI Bot seat while room is `waiting` |
| POST | `/rooms/:id/seat` | Room member | Voluntarily switch between `player` seat and `spectator` bench while `waiting` |
| POST | `/rooms/:id/seat-requests` | Room member | Create ephemeral consent request (`swap_seat` or `move_to_spectator`, 60s TTL) while `waiting` |
| POST | `/rooms/:id/seat-requests/:requestId/respond` | Target member | Target player accepts or declines (`decision: 'accept' \| 'decline'`); atomic swap/move only on consent |
| DELETE | `/rooms/:id/seat-requests/:requestId` | Requester/Owner/Admin | Cancel a pending seat-change request |
| POST | `/rooms/:id/rematch` | Host | Reset room table to `waiting` (resets non-owner human `isReady` to `false`) while preserving cumulative `seriesScores` |
| GET | `/stages/:id/matches` | Public room / Member | Scrubbed `publicState` + viewer-only `myPrivateState` + `turnDeadlineAt` |
| GET | `/stages/:id/leaderboard` | Public room / Member | Live or finalized stage leaderboard |
| POST | `/rooms/:id/tournament` | Host | Create or return the room's tournament |
| POST | `/tournaments/:id/stages` | Host | Add compatible stage |
| POST | `/matches/:id/actions` | Match player | Optional HTTP fallback for an authoritative match action |
| POST | `/stages/:id/start` | Host | Lock roster using **ready seated players only** (`isReady === true`) and start stage (`countdownSeconds` for 3-2-1 sync) |
| POST | `/stages/:id/finalize` | Host/system | Idempotent stage finalization (also auto-triggered when due or 100% finished) |

## 4. CreateRoomRequest

```json
{
  "playMode": "elimination",
  "name": "Mini Game Challenge",
  "description": "Three rounds",
  "visibility": "private",
  "password": "optional-room-password",
  "maxPlayers": 100,
  "allowGuests": true,
  "allowSpectators": true
}
```

`playMode` is mandatory. `maxPlayers` is optional; when omitted, the backend derives the game ceiling automatically (`manifest.maxPlayers`, e.g., `4` for Cờ Cá Ngựa, `10` for Vẽ & Đoán Từ, `2` for single-table Caro / `32` for Caro bracket, `100` for solo modes). When provided explicitly, server validates game bounds. Password is hashed with Argon2id.

The join limit is 20 attempts per IP per minute across all rooms. For a single code the limit is 8 attempts per IP per minute, or 10 for rooms with at least 10 seats and no password.

## 5. Game catalog response

Each item exposes only public fields:

```json
{
  "gameKey": "pikachu-matching",
  "version": "1.0.0",
  "name": "Pikachu",
  "supportedPlayModes": ["elimination"],
  "supportedFormats": ["solo"],
  "minPlayers": 1,
  "maxPlayers": 3000,
  "executionModel": "client_completion_verified",
  "validationStrategy": "seeded_action_replay",
  "configSchema": {},
  "defaultConfig": {}
}
```

Do not expose answer keys, private seed, validation secrets or hidden card/board state.

## 6. CreateStageRequest

`playMode` is inherited from the tournament and must not be independently chosen by the client.

```json
{
  "name": "Round 1 - Sliding Puzzle",
  "stageNumber": 1,
  "gameVersionId": "uuid",
  "stageType": "completion_elimination",
  "participantFormat": "solo",
  "durationSeconds": 180,
  "maxAttempts": 1,
  "gameConfig": {"difficulty": "medium"},
  "scoringRule": {"primaryMetric": "elapsed_ms", "direction": "asc"},
  "advancementRule": {"type": "top_percent", "value": 50},
  "tieBreakRule": {"fields": ["moves", "server_received_at"]}
}
```

Backend validates `stageType` and `participantFormat` against the tournament playMode and game manifest. Reject incompatible combinations with `422 GAME_MODE_INCOMPATIBLE` or `422 PARTICIPANT_FORMAT_UNSUPPORTED`.

## 7. Head-to-head action API

Draw & Guess accepts concurrent guesses for versions in the current drawing phase up to its deadline. A previous turn or a future version is rejected. Scoring uses the server receipt time.

Match snapshots use one-based `sides[].sideNo` values from 1 through 10. Each game enforces its own smaller limit where applicable.

`POST /matches/{matchId}/actions` is an optional fallback/debug path; the primary live path is Socket.IO `match:action`.

```json
{
  "idempotencyKey": "uuid",
  "expectedStateVersion": 12,
  "action": {"type": "place_mark", "row": 2, "column": 1}
}
```

The server authenticates the actor from the session, verifies match membership/turn/game rules/state version, commits the accepted action and returns the new public state. Client-supplied winner/final state is never accepted.

## 8. Validation and error codes

In addition to the common errors in the baseline API spec:

| Code | HTTP | Meaning |
|---|---:|---|
| `PLAY_MODE_REQUIRED` | 400 | Room creation omitted playMode |
| `GAME_MODE_INCOMPATIBLE` | 422 | Game version does not support selected playMode |
| `PARTICIPANT_FORMAT_UNSUPPORTED` | 422 | Game does not support selected format |
| `PLAYER_COUNT_OUT_OF_RANGE` | 422 | Expected player count outside game limits |
| `MATCH_ACTION_OUT_OF_TURN` | 409 | Actor is not allowed to act now |
| `MATCH_STATE_VERSION_CONFLICT` | 409 | Client acted on stale state |
| `MATCH_ACTION_INVALID` | 422 | Action violates game rules |

---

# REST API Specification — `/api/v1`

## 1. Quy ước chung

- Base path: `/api/v1`.
- Request/response JSON dùng camelCase.
- Timestamp ISO-8601 UTC.
- Account requests gửi `Authorization: Bearer <Supabase access token>`.
- Guest requests gửi guest access token/cookie theo cấu hình deployment.
- Mọi endpoint kiểm tra quyền server-side.
- Các lệnh thay đổi state quan trọng nhận `Idempotency-Key` header.
- Danh sách lớn dùng cursor pagination.

### Success envelope

```json
{
  "data": {},
  "meta": { "requestId": "uuid" }
}
```

### Error envelope

```json
{
  "error": {
    "code": "ROOM_FULL",
    "message": "Phòng đã đủ số lượng người chơi.",
    "details": {},
    "requestId": "uuid"
  }
}
```

HTTP status guideline:
- `200`: read/update success.
- `201`: resource created.
- `202`: accepted async action.
- `400`: payload/schema invalid.
- `401`: missing/invalid auth.
- `403`: authenticated but not authorized.
- `404`: resource not found or intentionally hidden.
- `409`: state conflict, capacity conflict, idempotency conflict.
- `422`: semantically invalid config/submission.
- `429`: rate limited.
- `500`: unexpected error; response includes requestId only, never stack trace.

## 2. Auth and identity

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| GET | `/me` | Account/Guest | Lấy identity hiện tại |
| POST | `/guest-sessions/upgrade` | Guest + Account proof | Link guest identity vào account (P1) |
| DELETE | `/sessions/current` | Account/Guest | Revoke/logout session |

MVP không cần endpoint tạo guest độc lập. `POST /rooms/join` là luồng hợp nhất: nếu request không có account token nhưng gửi nickname hợp lệ, backend tạo guest player, thêm membership và set guest session cookie `HttpOnly; Secure; SameSite` trong cùng workflow. Nếu request có Supabase access token, backend map auth user sang player record hiện có. Không trả guest token dài hạn trong JSON và không lưu guest token trong localStorage.

## 3. Game catalog

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| GET | `/play-modes` | Public | Ba loại hình chơi hỗ trợ |
| GET | `/games?playMode=...` | Public | Chỉ game published tương thích playMode |
| GET | `/games/:gameKey/versions/:version` | Public | Metadata/config schema public của game version |
| POST | `/admin/games` | Admin | Tạo game metadata |
| POST | `/admin/games/:gameId/versions` | Admin | Publish game version |
| PATCH | `/admin/games/:gameId` | Admin | Enable/disable/update metadata |

Public game response không bao gồm answer key, server secret hoặc private validation rules.

## 4. Rooms

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| POST | `/rooms` | Account | Tạo room |
| GET | `/rooms/:roomId` | Member/Admin hoặc public room | Room summary |
| GET | `/rooms/:roomId/snapshot` | Member/Spectator | Snapshot đầy đủ để reconnect |
| POST | `/rooms/join` | Guest/Account | Join bằng room code + password |
| POST | `/rooms/:roomId/leave` | Member | Rời phòng |
| POST | `/rooms/:roomId/close` | Owner/Admin | Đóng phòng |
| GET | `/rooms/:roomId/members` | Host/Referee/Member theo policy | Danh sách phân trang |
| POST | `/rooms/:roomId/members/:playerId/kick` | Host/Co-host permission | Kick member |
| POST | `/rooms/:roomId/members/:playerId/ban` | Host | Ban khỏi room |
| PATCH | `/rooms/:roomId/members/:playerId/role` | Owner | Cấp/revoke Co-host/Referee |

Create room request:

```json
{
  "playMode": "elimination",
  "name": "Ultimate Mini Game",
  "description": "Thi đấu nhiều vòng",
  "visibility": "private",
  "password": "optional-room-password",
  "maxPlayers": 100,
  "allowGuests": true,
  "allowSpectators": true
}
```

Join request:

```json
{
  "roomCode": "ABC123XY",
  "password": "optional",
  "displayName": "Thanh"
}
```

Request có thể gửi kèm Supabase Bearer token nếu là account; không có token thì backend tạo Guest. Response trả room + player public profile; Guest session được set bằng cookie HttpOnly. Backend phải atomically kiểm tra capacity và insert room membership. Không dựa vào count ở frontend.

## 5. Tournament builder

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| POST | `/rooms/:roomId/tournament` | Host | Tạo tournament cho room |
| GET | `/tournaments/:tournamentId` | Authorized | Tournament detail |
| PATCH | `/tournaments/:tournamentId` | Host, draft only | Sửa thông tin |
| POST | `/tournaments/:tournamentId/stages` | Host, draft only | Thêm stage |
| PATCH | `/tournaments/:tournamentId/stages/:stageId` | Host, draft only | Sửa stage |
| DELETE | `/tournaments/:tournamentId/stages/:stageId` | Host, draft only | Xóa stage |
| POST | `/tournaments/:tournamentId/stages/reorder` | Host, draft only | Sắp xếp stage |
| POST | `/tournaments/:tournamentId/validate` | Host | Validate toàn bộ config + preview |
| POST | `/tournaments/:tournamentId/publish` | Host | Khóa cấu hình và mở giải/registration |
| POST | `/tournaments/:tournamentId/registration/open` | Host | Mở đăng ký |
| POST | `/tournaments/:tournamentId/registration/close` | Host | Đóng đăng ký |

Stage create request:

```json
{
  "name": "Vòng 1 - Xếp hình",
  "stageNumber": 1,
  "gameVersionId": "uuid",
  "stageType": "completion_elimination",
  "participantFormat": "solo",
  "durationSeconds": 180,
  "maxAttempts": 1,
  "gameConfig": { "boardSize": 4, "difficulty": "normal" },
  "scoringRule": {
    "primaryMetric": "elapsedMs",
    "direction": "asc",
    "secondaryMetrics": ["moves"]
  },
  "advancementRule": { "type": "top_percent", "value": 50 },
  "tieBreakRule": { "policy": "strict_quota", "then": ["serverReceivedAt", "participantId"] }
}
```

Backend validate `gameConfig` theo `gameVersion.configSchema`, `supportedPlayModes`, `supportedFormats`, player limits, duration bounds và `advancementRule` schema. `playMode` được kế thừa từ room/tournament, không cho client tự đổi ở cấp stage. Không nhận `clientEntry` hoặc script từ Host.

## 6. Participants and teams

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| GET | `/tournaments/:id/participants` | Host/Referee/Member policy | Danh sách participant cursor paginated |
| POST | `/tournaments/:id/participants/:playerId/remove` | Host | Remove trước khi giải start |
| POST | `/stages/:stageId/teams/auto-assign` | Host | Tạo đội theo rule |
| POST | `/stages/:stageId/teams` | Host | Tạo đội thủ công |
| PATCH | `/stages/:stageId/teams/:teamId` | Host, trước khi lock | Sửa roster/name |
| POST | `/stages/:stageId/teams/lock` | Host | Lock roster |

MVP team assignment cần bảo đảm mỗi stage participant chỉ thuộc tối đa một team trong stage.

## 7. Stage operations

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| POST | `/stages/:stageId/start` | Host/authorized | Start countdown và stage |
| POST | `/stages/:stageId/pause` | Host/authorized | Pause nếu feature bật |
| POST | `/stages/:stageId/resume` | Host/authorized | Resume |
| POST | `/stages/:stageId/finalize` | Host/authorized | Yêu cầu finalize; backend thực hiện idempotent |
| POST | `/stages/:stageId/cancel` | Host/Admin | Cancel với reason |
| GET | `/stages/:stageId/leaderboard` | Authorized | Leaderboard cursor paginated |
| GET | `/stages/:stageId/results` | Authorized | Final results |
| GET | `/stages/:stageId/matches` | Authorized | Match list/bracket |

Start request:

```json
{ "countdownSeconds": 10 }
```

Finalize phải an toàn khi gọi nhiều lần. Nếu stage đã COMPLETED, trả kết quả hiện tại thay vì tạo kết quả mới.

## 8. Attempts and game sessions

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| POST | `/stages/:stageId/sessions` | Player in stage | Lấy/khởi tạo game session nếu HTTP flow được dùng |
| POST | `/sessions/:sessionId/attempts` | Player owning session | Start attempt |
| POST | `/attempts/:attemptId/submit` | Player owning attempt | Submit kết quả; yêu cầu Idempotency-Key |
| GET | `/attempts/:attemptId` | Owner/Host/Referee | Xem trạng thái attempt |

Trong realtime gameplay, elimination/score_attack dùng start/submit qua Socket.IO theo `REALTIME_EVENTS.md`; head_to_head dùng `match:action` và authoritative state, không gửi game score để quyết định thắng/thua; REST route vẫn tồn tại để hỗ trợ fallback/retry và debug. Chỉ một đường xử lý service logic dùng chung, không fork business logic giữa REST và Socket.

## 9. Leaderboards and history

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| GET | `/tournaments/:id/leaderboard` | Authorized | Overall leaderboard |
| GET | `/tournaments/:id/results` | Authorized | Kết quả cuối giải |
| GET | `/players/me/history` | Account | Lịch sử của user |
| GET | `/rooms/:roomId/audit` | Host/Admin | Audit trail có pagination |

Public leaderboard chỉ hiển thị display name, avatar public, rank, score/metrics được phép; không hiển thị email/guest token/internal identifiers.

## 10. Admin

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| GET | `/admin/overview` | Admin | Tổng quan hoạt động |
| GET | `/admin/users` | Admin | Tìm kiếm user |
| POST | `/admin/users/:playerId/suspend` | Admin | Suspend và reason |
| POST | `/admin/rooms/:roomId/close` | Admin | Close room và reason |
| GET | `/admin/audit-logs` | Admin | Audit log pagination |
| GET | `/admin/system/metrics` | Admin | Application metrics summary |

## 11. Idempotency

- Client tạo UUID idempotency key cho command/submission.
- Backend lưu idempotency key và resource kết quả trong transaction.
- Cùng key + cùng payload: trả kết quả cũ.
- Cùng key + payload khác: `409 IDEMPOTENCY_CONFLICT`.
- Các thao tác bắt buộc có idempotency: create room (tùy), join room, start stage, start attempt, submit attempt, finalize stage, adjudicate match.

## 12. Error code registry

| Code | HTTP | Ý nghĩa |
|---|---:|---|
| `VALIDATION_ERROR` | 400 | Body/query invalid |
| `AUTH_REQUIRED` | 401 | Thiếu token |
| `AUTH_TOKEN_INVALID` | 401 | Token hết hạn/sai |
| `ROLE_FORBIDDEN` | 403 | Không đủ quyền |
| `ROOM_NOT_FOUND` | 404 | Không tìm thấy/ẩn room |
| `ROOM_FULL` | 409 | Đủ capacity |
| `ROOM_HOST_LIMIT_EXCEEDED` | 409 | Chủ phòng đã có 1 phòng đang mở (`details` trả `existingRoomId/Code/Name/Status`); truyền `replaceExisting: true` hoặc hủy phòng cũ trước |
| `ROOM_PASSWORD_INVALID` | 403 | Password sai |
| `STAGE_INVALID_STATE` | 409 | Stage state không cho phép action |
| `STAGE_CONFIG_LOCKED` | 409 | Config đã khóa |
| `SUBMISSION_TOO_LATE` | 422 | Nộp quá deadline |
| `SUBMISSION_INVALID` | 422 | Kết quả không hợp lệ |
| `ATTEMPT_ALREADY_SUBMITTED` | 409 | Attempt đã nộp |
| `IDEMPOTENCY_CONFLICT` | 409 | Idempotency key dùng sai payload |
| `RATE_LIMITED` | 429 | Quá giới hạn |
| `INTERNAL_ERROR` | 500 | Lỗi hệ thống |
