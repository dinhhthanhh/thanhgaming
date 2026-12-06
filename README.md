# Mini-game Tournament Platform — ThanhGaming Arena

**Phiên bản đặc tả:** 1.1 (Mode-first Architecture)  
**Trạng thái hiện tại:** Milestone M0 → M5 hoàn tất (Định danh Hybrid, Sảnh Realtime, 3 Engine thi đấu, 4 Trò chơi trực tiếp & Vận hành giải đấu nhiều vòng)  
**Production Web:** https://thanhgaming.vercel.app

---

## 1. Cấu trúc Monorepo

```text
thanhgaming/
├─ apps/
│  ├─ api/                      # NestJS Modular Monolith (REST /api/v1 + Socket.IO /socket.io)
│  │  └─ src/
│  │     ├─ common/             # Domain errors, request context, exception filter, Argon2id & rate limit
│  │     ├─ config/             # Native Node env loader & strict Zod validation
│  │     ├─ database/           # Prisma singleton & bounded connection pool
│  │     └─ modules/            # health, audit, auth, catalog, engines, rooms, tournaments, realtime
│  └─ web/                      # Next.js App Router + Tailwind CSS v4 + Socket.IO Client
│     └─ src/
│        ├─ app/                # Routes: /, /auth, /rooms/new, /join, /rooms/[roomId]
│        ├─ features/           # layout, landing, auth, rooms, games (4 games), tournament
│        └─ lib/                # env, supabase-auth, api-client, socket-client, labels
├─ packages/
│  └─ contracts/                # Shared Zod schemas, DTOs, Realtime contracts & deterministic game rules
├─ prisma/
│  ├─ schema.prisma             # 18 enum & 20 bảng PostgreSQL
│  ├─ migrations/               # Versioned SQL migrations + mode-first triggers + RLS policies
│  └─ sql/                      # Trigger bất biến play_mode, CHECK constraints & Supabase RLS
├─ docs/                        # Bộ đặc tả chi tiết (api/, realtime/, catalog/, database/)
├─ .github/workflows/ci.yml     # GitHub Actions CI
├─ .env.example                 # Biến môi trường mẫu (không chứa secret)
└─ README.md
```

---

## 2. Bốn trò chơi đã tích hợp sẵn theo 3 chế độ thi đấu

| Trò chơi (`gameKey`) | Tên hiển thị          | Chế độ (`playMode`) | Engine xử lý        | Cơ chế chấm kết quả                                                                                             |
| -------------------- | --------------------- | ------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------- |
| `caro`               | **Cờ Caro 5 Ô**       | `head_to_head`      | `MatchEngine`       | Bàn cờ 15x15 kiểm tra lượt & phiên bản nước đi trực tiếp trên máy chủ, tự chia nhánh 1v1 & xử lý miễn đấu (BYE) |
| `sliding-puzzle`     | **Xếp Hình Trượt Số** | `elimination`       | `EliminationEngine` | Sinh bàn cờ đảm bảo 100% giải được theo seed; xác minh toàn bộ chuỗi bước trượt trên máy chủ                    |
| `pikachu-matching`   | **Nối Hình Pikachu**  | `elimination`       | `EliminationEngine` | Thuật toán nối hình tối đa 2 góc rẽ (kể cả viền ngoài); xác minh từng cặp nối & đảo hình theo seed              |
| `flappy-bird`        | **Chim Bay Vượt Ống** | `score_attack`      | `ScoreEngine`       | HTML5 Canvas 60fps với độ cao cột ống đồng bộ theo seed giải đấu; kiểm tra thời hạn & ngưỡng vật lý             |

---

## 3. Cài đặt & Chạy Local

```bash
corepack enable
pnpm install
pnpm db:generate
cp .env.example .env
pnpm dev
```

| Lệnh                     | Mô tả                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `pnpm dev`               | Chạy song song Web (`http://localhost:3000`), API (`http://localhost:4000`) và watch `packages/contracts` |
| `pnpm lint`              | Kiểm tra ESLint strict trên toàn bộ monorepo                                                              |
| `pnpm format:check`      | Kiểm tra định dạng mã nguồn Prettier                                                                      |
| `pnpm typecheck`         | Kiểm tra kiểu TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`)                               |
| `pnpm test`              | Chạy toàn bộ unit test & HTTP/Socket.IO integration test bằng Vitest                                      |
| `pnpm build`             | Build production cho `@thanhgaming/contracts`, `@thanhgaming/api` và `@thanhgaming/web`                   |
| `pnpm db:migrate:deploy` | Áp dụng các migration có version lên cơ sở dữ liệu                                                        |
