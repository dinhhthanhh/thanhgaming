# Mini-game Tournament Platform

**Phiên bản đặc tả:** 1.1 (Mode-first Architecture)  
**Trạng thái hiện tại:** Milestone M0 — Foundation hoàn tất (sẵn sàng chuyển sang M1 — Identity & Room)  
**Mục tiêu tải MVP:** 100 kết nối đồng thời toàn nền tảng (mở rộng được mà không viết lại nghiệp vụ giải đấu)

---

## 1. Cấu trúc Monorepo

```text
thanhgaming/
├─ apps/
│  ├─ api/                      # NestJS Modular Monolith (REST /api/v1 + Health + Prisma)
│  └─ web/                      # Next.js App Router + Tailwind CSS v4 (Responsive Landing Shell)
├─ packages/
│  └─ contracts/                # Shared Zod schemas, mode-first invariants, API/Health envelopes
├─ prisma/
│  ├─ schema.prisma             # Prisma schema ánh xạ đầy đủ 18 enum & 20 bảng từ schema.sql
│  ├─ sql/                      # Trigger bất biến play_mode, CHECK constraints & Supabase RLS
│  └─ README.md                 # Quy trình tạo migration đầu tiên khi có DB credentials
├─ .github/workflows/ci.yml     # GitHub Actions CI (Prisma validate/generate, format, lint, typecheck, test, build)
├─ .env.example                 # Biến môi trường mẫu (không chứa secret)
└─ README.md
```

---

## 2. Yêu cầu môi trường & Cài đặt Local

- **Node.js:** `>= 22.12.0` (đã kiểm thử với `v24.11.1`)
- **Package Manager:** `pnpm@10.34.9` (quản lý qua Corepack)

### Kích hoạt `pnpm` và cài đặt dependencies

```bash
corepack enable
pnpm install
pnpm db:generate
```

### Cấu hình biến môi trường

Sao chép file mẫu sang `.env` (không bao giờ commit `.env`):

```bash
cp .env.example .env
```

> Ở Milestone M0, `apps/web` và `apps/api` đều có thể khởi chạy local ngay cả khi chưa điền thông tin Supabase/PostgreSQL thật: endpoint `/api/v1/health/live` trả `200 OK`, còn `/api/v1/health/ready` trả `503` với `checks.database.status = "not_configured"` cho tới khi cấu hình `DATABASE_URL` hợp lệ.

---

## 3. Lệnh phát triển & Kiểm tra chất lượng

| Lệnh                | Mô tả                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `pnpm dev`          | Chạy song song Web (`http://localhost:3000`), API (`http://localhost:4000`) và watch `packages/contracts` |
| `pnpm dev:web`      | Chỉ chạy Next.js frontend tại `http://localhost:3000`                                                     |
| `pnpm dev:api`      | Chỉ chạy NestJS API server tại `http://localhost:4000`                                                    |
| `pnpm lint`         | Chạy ESLint strict trên toàn bộ `packages/contracts`, `apps/api`, `apps/web`                              |
| `pnpm format:check` | Kiểm tra định dạng mã nguồn bằng Prettier                                                                 |
| `pnpm format`       | Tự động định dạng mã nguồn bằng Prettier                                                                  |
| `pnpm typecheck`    | Kiểm tra kiểu TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) toàn monorepo                 |
| `pnpm test`         | Chạy toàn bộ unit test & HTTP integration test bằng Vitest                                                |
| `pnpm build`        | Build production cho `@thanhgaming/contracts`, `@thanhgaming/api` và `@thanhgaming/web`                   |

### Health Endpoints (`apps/api`)

- Liveness: `GET http://localhost:4000/api/v1/health/live` (alias: `GET /health/live`)
- Readiness: `GET http://localhost:4000/api/v1/health/ready` (alias: `GET /health/ready`)

---

## 4. Database & Prisma Migrations

| Lệnh                     | Mô tả                                                         |
| ------------------------ | ------------------------------------------------------------- |
| `pnpm db:validate`       | Kiểm tra tính hợp lệ của `prisma/schema.prisma`               |
| `pnpm db:generate`       | Sinh `@prisma/client` từ `prisma/schema.prisma`               |
| `pnpm db:migrate`        | Tạo và chạy migration ở môi trường dev (`prisma migrate dev`) |
| `pnpm db:migrate:deploy` | Áp dụng các migration đã có version trên staging/production   |

Khi đã có thông tin kết nối PostgreSQL / Supabase trong `.env`, xem chi tiết các bước ghép `prisma/sql/mode_invariants_and_rls.sql` vào migration khởi tạo tại `prisma/README.md`.

---

## 5. Tài liệu đặc tả trong repository

> Lưu ý: Bộ đặc tả gốc hiện đặt trực tiếp ở thư mục gốc của repository (được giữ nguyên vị trí để không xóa/di chuyển tệp hiện có). Bảng dưới đây ánh xạ tên logic trong tài liệu với tệp thực tế:

| Tệp trong tài liệu            | Tệp thực tế trong repo                                                | Nội dung                                                                              |
| ----------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `SPECIFICATION.md`            | `SPECIFICATION.md`                                                    | PRD, kiến trúc, nghiệp vụ, phân quyền, tiêu chí nghiệm thu, roadmap                   |
| `database/schema.sql`         | `schema.sql`                                                          | Schema PostgreSQL khởi điểm cho các thực thể lõi                                      |
| `catalog/GAME_CATALOG.md`     | `GAME_CATALOG.md`                                                     | Danh mục game đề xuất, phân loại `playMode`/`participantFormat` và ưu tiên triển khai |
| `api/API_SPEC.md`             | `API_SPEC.md`                                                         | REST API, payload, mã lỗi và quy tắc idempotency                                      |
| `api/openapi.yaml`            | `openapi.yaml`                                                        | OpenAPI 3.1 baseline cho các REST endpoint chính                                      |
| `realtime/REALTIME_EVENTS.md` | `REALTIME_EVENTS.md`                                                  | Socket.IO handshake, event contracts, snapshot/reconnect                              |
| `AGENTS.md`                   | `AGENTS.md`                                                           | Quy tắc bắt buộc dành cho coding agent                                                |
| `tests/LOAD_TEST_PLAN.md`     | _(chưa có file riêng; mục tiêu nằm ở Mục 21 & 23 `SPECIFICATION.md`)_ | Kế hoạch kiểm thử tải 100 CCU và tiêu chí đạt                                         |
| `START_HERE_PROMPT.md`        | `START_HERE_PROMPT.md`                                                | Prompt khởi động ở M0 — Foundation                                                    |
| `.env.example`                | `.env.example`                                                        | Danh sách biến môi trường mẫu, không chứa secret                                      |

## 6. Những quyết định kiến trúc & nghiệp vụ đã chốt (V1.1 — Mode-first)

- **Luồng tạo phòng bắt buộc:** Chọn loại hình chơi trước (`head_to_head`, `elimination`, `score_attack`) → lọc danh mục game tương thích → chọn game & cấu hình luật/`participantFormat` → nhập thông tin phòng & tạo phòng.
- **Tách trục độc lập:** `participantFormat` (`solo`, `one_vs_one`, `two_vs_two`, `free_for_all`, `team_vs_team`) độc lập với `playMode`.
- **Ba Engine chuyên biệt:** `MatchEngine`, `EliminationEngine`, `ScoreEngine`; MVP một room/tournament cố định một `playMode` xuyên suốt các vòng (mixed-mode final là P2).
- **Tham gia Hybrid:** Host bắt buộc có tài khoản (Supabase Auth); Player có thể tham gia bằng Guest token (`HttpOnly` cookie) hoặc tài khoản; Spectator chỉ xem khi được phép.
- **Stack MVP:** Next.js App Router + NestJS Modular Monolith (REST + Socket.IO) + Prisma + Supabase PostgreSQL/Auth (chưa dùng Redis, không chạy code JS tùy ý từ người dùng).
