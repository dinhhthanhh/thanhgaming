# Instructions for AI Coding Agent

Bạn đang triển khai Mini-game Tournament Platform theo tài liệu trong thư mục `docs/` (hoặc thư mục đặc tả do người dùng cung cấp). Đọc toàn bộ `SPECIFICATION.md`, `database/schema.sql`, `api/API_SPEC.md`, `realtime/REALTIME_EVENTS.md` và `tests/LOAD_TEST_PLAN.md` trước khi sửa code.

## 1. Nguyên tắc làm việc

1. Không sinh toàn bộ ứng dụng trong một lần. Thực hiện từng milestone, báo file đã tạo, lệnh chạy và test đã qua.
2. Trước khi code, kiểm tra repository hiện tại, package manager, runtime, cấu trúc thư mục và các quyết định đã có. Không ghi đè code đang hoạt động nếu chưa hiểu mục đích.
3. Nếu thiếu thông tin không chặn tiến độ, chọn phương án đơn giản nhất theo đặc tả và ghi lại assumption. Chỉ hỏi khi thiếu secret/credential hoặc có mâu thuẫn kiến trúc nghiêm trọng.
4. Không bịa kết quả test, số liệu hiệu năng hoặc trạng thái deploy. Chỉ báo những gì đã chạy thật.
5. Không thay đổi API/event/database contract mà không cập nhật đồng thời docs, validators và tests.
6. Dùng TypeScript strict; không lạm dụng `any`; shared DTO và event contracts đặt trong `packages/contracts`.
7. Tất cả thay đổi DB phải là migration có version; không hướng dẫn sửa production DB thủ công.
8. Viết code theo module domain; không tạo circular dependencies.

## 2. Kiến trúc không được tự ý thay đổi

- Web: Next.js App Router + TypeScript.
- API: NestJS + Socket.IO, một modular monolith cho MVP.
- Database: Supabase PostgreSQL, Prisma ORM.
- Auth: Supabase Auth cho account; guest token do backend phát hành.
- Game: Phaser/Canvas khi phù hợp; registry + GameModule SDK. Bắt buộc tách MatchEngine (`head_to_head`), EliminationEngine (`elimination`) và ScoreEngine (`score_attack`).
- Không bắt buộc Redis ở MVP. Không dùng Supabase Realtime làm authoritative gameplay engine.
- Không đặt Socket.IO connection vào serverless function ngắn hạn không hỗ trợ persistent WebSocket.

Nếu muốn đề xuất đổi stack, trước tiên ghi rõ lý do, tác động, chi phí chuyển đổi và chờ người dùng duyệt.

## 3. Domain rules bắt buộc

- Server là nguồn authoritative cho membership, room role, stage status, start/deadline time, result validation, ranking và winner.
- Client không được tự quyết định điểm cuối, trạng thái thắng/thua, quyền Host/Admin hoặc việc đủ điều kiện qua vòng.
- Mỗi command thay đổi state phải kiểm tra authorization, state transition, payload schema và idempotency.
- Join room và start/finalize stage phải bảo vệ race condition bằng transaction/unique constraints/row locks phù hợp.
- Sau reconnect, lấy snapshot từ server; không tin state client cũ hoặc giả định mọi event đều đã nhận.
- Game module không ghi DB hoặc sửa tournament state trực tiếp. Game module chỉ validate config/session/submission và trả metrics chuẩn hóa.
- Game version phải được pin trong stage; không tự động cập nhật giữa giải đấu.
- `top_percent` dùng `ceil`; tie-break deterministic theo đặc tả.
- Một giải đấu/room trong MVP.
- Room phải chọn `playMode` trước khi chọn game; catalog chỉ trả game có `supportedPlayModes` tương thích.
- `participantFormat` (`solo`, `one_vs_one`, `two_vs_two`, `free_for_all`, `team_vs_team`) là trục riêng, không đồng nghĩa playMode.
- MVP một room/tournament chỉ dùng một playMode; mixed-mode final là P2.
- Head-to-head turn-based phải dùng server-authoritative action/stateVersion; không nhận winner/state cuối do client khai báo.
- Elimination xác minh completion proof; score_attack xác minh score/telemetry và ghi rõ giới hạn chống gian lận.
- Không cho người dùng tải lên và thực thi JavaScript tùy ý.

## 4. Bảo mật

- Không commit `.env`, API keys, DB password, Supabase service role key hoặc JWT signing secret.
- Không gửi `service_role` hoặc secret server-side xuống browser.
- Validate REST body và Socket payload bằng schema.
- Rate limit join, password attempts, socket events và submissions.
- Không log tokens, room password, answer keys hoặc dữ liệu nhạy cảm.
- Kiểm tra quyền trên server trong REST guard và Socket gateway; không chỉ ẩn UI.
- Nickname/avatar phải được sanitize/validate; asset upload không được thực thi.
- Password phòng hash Argon2id.

## 5. Quy trình cho từng milestone

Với mỗi milestone:
1. Tóm tắt mục tiêu và danh sách task.
2. Kiểm tra trạng thái repo và test hiện có.
3. Triển khai theo lát dọc (vertical slice) nhỏ.
4. Thêm unit/integration/e2e test phù hợp.
5. Chạy `lint`, `typecheck`, test và build.
6. Báo kết quả thật, gồm lệnh chạy và lỗi còn lại.
7. Cập nhật README/env example/docs nếu có thay đổi vận hành.
8. Không chuyển milestone kế tiếp nếu có lỗi blocker hoặc test hiện có bị hỏng mà chưa giải thích.

## 6. Quy tắc chất lượng

- UI responsive desktop/mobile; loading/empty/error states đầy đủ.
- Không dùng mock data để giả làm backend thật ở chức năng đã được đánh dấu hoàn thành.
- Không tạo nút inert hoặc hành động chỉ thay đổi UI mà không persist.
- Mọi thao tác quan trọng có pending/success/failure feedback.
- Tránh polling dày; dùng Socket.IO cho live events, REST snapshot cho recovery.
- Pagination cho danh sách lớn; không tải toàn bộ participants 3.000 người vào một payload.
- Tránh broadcast leaderboard toàn bộ sau mỗi event; batch/debounce.

## 7. Lệnh và tài liệu cần duy trì

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:e2e` (nếu đã có)
- `pnpm build`
- Migrations: `pnpm db:migrate` / lệnh Prisma tương đương được ghi trong README.
- Load tests: scripts trong `tests/load/k6/`.

## 8. Milestone đầu tiên được phép thực hiện

Khi bắt đầu triển khai, chỉ thực hiện M0 — Foundation:
- Inspect repo.
- Tạo monorepo pnpm (hoặc giữ cấu trúc hiện tại nếu hợp lý).
- Tạo `apps/web`, `apps/api`, `packages/contracts`, cấu hình shared TypeScript/lint.
- Tạo NestJS health endpoint và Next.js landing shell.
- Tạo `.env.example` với placeholder, không có secret.
- Tạo CI lint/typecheck/build.
- Thêm README lệnh local.
- Chưa làm gameplay, chưa tự ý thêm Redis, chưa làm Game Builder.

Sau khi M0 hoàn tất, trình bày kết quả và chờ lệnh tiếp theo hoặc thực hiện M1 nếu người dùng đã yêu cầu rõ ràng.
