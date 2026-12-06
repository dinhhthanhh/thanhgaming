# Mini-game Tournament Platform

**Phiên bản đặc tả:** 1.1 (Mode-first Architecture)  
**Trạng thái hiện tại:** Milestone M1 — Identity & Room hoàn tất (sẵn sàng chuyển sang M2 — Realtime Lobby)  
**Mục tiêu tải MVP:** 100 kết nối đồng thời toàn nền tảng (mở rộng được mà không viết lại nghiệp vụ giải đấu)

---

## 1. Cấu trúc Monorepo

```text
thanhgaming/
├─ apps/
│  ├─ api/                      # NestJS Modular Monolith (Health, Auth, Catalog, Rooms, Audit)
│  │  └─ src/
│  │     ├─ common/             # Domain errors, request context, exception filter, Argon2id & rate limit
│  │     ├─ config/             # Native Node env loader & strict Zod validation
│  │     ├─ database/           # Prisma singleton & bounded connection pool
│  │     └─ modules/            # Domain modules: health, audit, auth, catalog, rooms
│  └─ web/                      # Next.js App Router + Tailwind CSS v4 (Same-origin /api/v1 rewrite)
│     └─ src/
│        ├─ app/                # Routes: /, /auth, /rooms/new, /join, /rooms/[roomId]
│        ├─ features/           # Domain UI: layout, landing, auth, rooms
│        └─ lib/                # Env, Supabase Auth-JS singleton, typed API client, labels
├─ packages/
│  └─ contracts/                # Shared Zod schemas: common, health, catalog, auth, rooms
├─ prisma/
│  ├─ schema.prisma             # 18 enum & 20 bảng PostgreSQL
│  ├─ migrations/               # Versioned SQL migrations + mode-first triggers + RLS policies
│  └─ sql/                      # Trigger bất biến play_mode, CHECK constraints & Supabase RLS
├─ docs/                        # Bộ đặc tả chi tiết (api/, realtime/, catalog/, database/)
├─ .github/workflows/ci.yml     # GitHub Actions CI (Prisma, format, lint, typecheck, test, build)
├─ .env.example                 # Biến môi trường mẫu (không chứa secret)
└─ README.md
```

---

## 2. Yêu cầu môi trường & Cài đặt Local

- **Node.js:** `>= 22.12.0` (đang chạy chuẩn `v24.11.1`)
- **Package Manager:** `pnpm@10.34.9` (quản lý qua Corepack)

```bash
corepack enable
pnpm install
pnpm db:generate
cp .env.example .env
```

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

### Các Endpoint REST chính (M0 & M1)

- **Health:** `GET /health`, `GET /health/live`, `GET /health/ready` (cùng bí danh dưới `/api/v1/health/*`)
- **Identity:** `GET /api/v1/me`, `PATCH /api/v1/me`, `DELETE /api/v1/sessions/current`
- **Catalog (Mode-first):** `GET /api/v1/play-modes`, `GET /api/v1/games?playMode=...`, `GET /api/v1/games/:gameKey/versions/:version`
- **Rooms & Moderation:**
  - `POST /api/v1/rooms` (yêu cầu tài khoản Host, bắt buộc `playMode`)
  - `POST /api/v1/rooms/join` (Account hoặc Guest `HttpOnly` cookie, khóa hàng `FOR UPDATE`, Argon2id)
  - `GET /api/v1/rooms/:roomId`, `GET /api/v1/rooms/:roomId/members` (cursor pagination)
  - `POST /api/v1/rooms/:roomId/leave`, `POST /api/v1/rooms/:roomId/close`
  - `POST /api/v1/rooms/:roomId/members/:playerId/kick`, `POST .../ban`, `PATCH .../role`

---

## 4. Database & Prisma Migrations

| Lệnh                     | Mô tả                                                         |
| ------------------------ | ------------------------------------------------------------- |
| `pnpm db:validate`       | Kiểm tra tính hợp lệ của `prisma/schema.prisma`               |
| `pnpm db:generate`       | Sinh `@prisma/client` từ `prisma/schema.prisma`               |
| `pnpm db:migrate`        | Tạo và chạy migration ở môi trường dev (`prisma migrate dev`) |
| `pnpm db:migrate:deploy` | Áp dụng các migration đã có version trên staging/production   |

---

## 5. Tài liệu đặc tả trong repository

| Đường dẫn                          | Nội dung                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| `SPECIFICATION.md`                 | PRD, kiến trúc, nghiệp vụ, phân quyền, tiêu chí nghiệm thu, roadmap                   |
| `AGENTS.md`                        | Quy tắc bắt buộc dành cho coding agent                                                |
| `docs/database/schema.sql`         | Schema PostgreSQL chuẩn cho toàn bộ thực thể lõi                                      |
| `docs/catalog/GAME_CATALOG.md`     | Danh mục game đề xuất, phân loại `playMode`/`participantFormat` và ưu tiên triển khai |
| `docs/api/API_SPEC.md`             | REST API, payload, mã lỗi và quy tắc idempotency                                      |
| `docs/api/openapi.yaml`            | OpenAPI 3.1 baseline cho các REST endpoint chính                                      |
| `docs/realtime/REALTIME_EVENTS.md` | Socket.IO handshake, event contracts, snapshot/reconnect                              |
| `.env.example`                     | Danh sách biến môi trường mẫu, không chứa secret                                      |
