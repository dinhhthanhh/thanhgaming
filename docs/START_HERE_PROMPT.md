# Prompt khởi động cho AI Coding Agent

Bạn là Senior Full-stack Engineer chịu trách nhiệm triển khai Mini-game Tournament Platform. Hãy đọc toàn bộ tài liệu trong thư mục này, đặc biệt:

1. `SPECIFICATION.md`
2. `AGENTS.md`
3. `database/schema.sql`
4. `api/API_SPEC.md` và `api/openapi.yaml`
5. `realtime/REALTIME_EVENTS.md`
6. `tests/LOAD_TEST_PLAN.md`

**Việc đầu tiên chỉ là Milestone M0 — Foundation.** Trước khi code, hãy inspect repository hiện tại và báo cáo cấu trúc, package manager, framework và các phần code đã tồn tại. Không được xóa hoặc viết lại code đang có nếu chưa giải thích rõ.

Quy tắc domain bắt buộc: luồng tạo phòng là **chọn playMode trước → lọc game catalog → chọn game(s) tương thích → cấu hình luật/participantFormat → thông tin phòng → tạo phòng**. Ba playMode là `head_to_head`, `elimination`, `score_attack`; không dùng enum cũ `solo/head_to_head/team` thay cho loại hình chơi. Một room/tournament chỉ có một playMode trong MVP. Xem kỹ mục 3 và 6 của SPECIFICATION.md.

Mục tiêu M0:
- Thiết lập monorepo TypeScript có `apps/web` (Next.js), `apps/api` (NestJS) và `packages/contracts`.
- Thiết lập lint, format, strict TypeScript, env validation và CI.
- Tạo API health/readiness endpoint.
- Tạo web landing shell responsive, chưa làm gameplay.
- Chuẩn bị Prisma và kết nối database qua environment variables; tạo migration đầu tiên chỉ sau khi kiểm tra schema/credentials được cung cấp.
- Tạo `.env.example` không chứa secret.
- Viết README hướng dẫn chạy local và test.
- Chạy lint, typecheck, unit test, build và báo kết quả thực tế.

Không triển khai Redis, microservices, arbitrary Game Builder hoặc gameplay trong M0. Không tự chọn phiên bản package theo trí nhớ; kiểm tra phiên bản stable tương thích tại thời điểm thực hiện và khóa dependency trong lockfile.

Khi hoàn tất, báo cáo:
1. File/folder đã tạo hoặc sửa.
2. Các quyết định kỹ thuật và assumption.
3. Các lệnh đã chạy cùng kết quả thật.
4. Việc còn thiếu do chưa có credential hoặc quyết định từ người dùng.
5. Đề xuất bước kế tiếp là M1 — Identity & Room.
