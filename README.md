# Mini-game Tournament Platform — ThanhGaming Arena (v2.0)

**Phiên bản đặc tả:** 2.0 (Mode-first Architecture + Hidden-State Party Engine + Free Cloud Deploy)  
Nền tảng có 4 nhóm phòng, 9 trò chơi, sảnh công khai, bot, đồng hồ lượt và bảng xếp hạng.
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
│        ├─ features/           # layout, landing, auth, rooms, games (9 games), tournament
│        └─ lib/                # env, supabase-auth, api-client, socket-client, server-clock, sound-effects
├─ packages/
│  └─ contracts/                # Shared Zod schemas, DTOs, Realtime contracts & deterministic game rules
├─ prisma/
│  ├─ schema.prisma             # 18 enum & 20 bảng PostgreSQL
│  ├─ migrations/               # Versioned SQL migrations + mode-first triggers + RLS policies
│  └─ sql/                      # Trigger bất biến play_mode, CHECK constraints & Supabase RLS
├─ docs/                        # Bộ đặc tả chi tiết (api/, realtime/, catalog/, database/)
├─ Dockerfile.api               # Multi-stage Node 22 Alpine build cho backend NestJS + Socket.IO
├─ render.yaml                  # Render Free Blueprint (0đ/tháng, Singapore region)
├─ .github/workflows/ci.yml     # GitHub Actions CI
├─ .env.example                 # Biến môi trường mẫu (không chứa secret)
└─ README.md
```

---

## 2. Chín trò chơi tích hợp sẵn theo 4 trải nghiệm tạo phòng

| Trò chơi (`gameKey`) | Tên hiển thị                  | Nhóm tạo phòng (`experienceCategory`) | DB `playMode`  |                 Ghế | Engine & Cơ chế chống gian lận                                                                    |
| -------------------- | ----------------------------- | ------------------------------------- | -------------- | ------------------: | ------------------------------------------------------------------------------------------------- |
| `caro`               | **Cờ Caro**                   | `duel_1v1`                            | `head_to_head` | 2 (nhánh tối đa 32) | `MatchEngine`: nối 4 hoặc 5 quân theo luật phòng, có đồng hồ lượt và Bot AI             |
| `co-ca-ngua`         | **Cờ Cá Ngựa**                | `party_ffa`                           | `head_to_head` |                 2–4 | `MatchEngine`: xúc xắc server-authoritative, đá ngựa, 1–4 ngựa/chuồng, Bot AI                     |
| `draw-and-guess`     | **Vẽ & Đoán Từ**              | `party_ffa`                           | `head_to_head` |                2–10 | `MatchEngine` phát từ riêng cho người vẽ, đồng bộ nét vẽ và chấm điểm theo thời gian đoán          |
| `uno`                | **Bài UNO Sắc Màu**           | `party_ffa`                           | `head_to_head` |                 2–6 | `MatchEngine` (Hidden-State): cộng dồn `+2/+4`, 2p Reverse=Skip, bài riêng qua kênh `player:{id}` |
| `exploding-kittens`  | **Mèo Nổ Đấu Trí**            | `party_ffa`                           | `head_to_head` |                 2–5 | `MatchEngine` (Hidden-State): Defuse giấu bom, Xem trước 3 lá, cửa sổ 3s chặn _Không!_, cặp mèo   |
| `sliding-puzzle`     | **Xếp Hình Trượt Số**         | `elimination`                         | `elimination`  |               1–100 | `EliminationEngine`: bàn 3×3/4×4 giải được theo seed, phím Mũi tên/WASD + vuốt cảm ứng            |
| `pikachu-matching`   | **Nối Hình Pikachu**          | `elimination`                         | `elimination`  |               1–100 | `EliminationEngine`: tia sét SVG nối tối đa 2 góc rẽ, Gợi ý cặp & tự đảo hình khi bế tắc          |
| `flappy-bird`        | **Chim Bay Vượt Ống**         | `score_attack`                        | `score_attack` |               1–100 | `ScoreEngine`: Canvas HiDPI đồng bộ cột ống theo seed, tự chốt điểm khi chạm `00:00`              |
| `block-blast`        | **Xếp Gạch Nổ (Block Blast)** | `score_attack`                        | `score_attack` |               1–100 | `ScoreEngine` (Seeded Replay): khay 3 gạch 8×8 công bằng theo seed, combo xóa hàng/cột            |

Mở **Cách chơi** trong phòng để xem luật từng trò. Trên điện thoại, bạn có thể phóng to bàn Caro, vuốt ô số và chạm để đặt khối. Bàn chơi được tải theo trò đã chọn.

Trong **Vẽ & Đoán Từ**, mỗi cụm gạch ứng với một tiếng. Ví dụ, “con mèo” hiển thị `___ ___`. Các cách nhập “con mèo”, “con meo” và “conmeo” đều được chấp nhận. Mức Khó ưu tiên thành ngữ, tục ngữ và ca dao quen thuộc (70%), xen kẽ tình huống vui (30%). Máy chủ chỉ chọn từ kho đi kèm ứng dụng và tránh lặp lại cả những lựa chọn đã bỏ qua.

### Tính năng nổi bật v2.0

- **Tạo phòng atomic 1 bước (`/rooms/new`):** Chọn 1 trong 4 thẻ trải nghiệm → tự sinh form luật động từ `uiConfigFields` → tạo phòng + giải đấu + vòng đấu trong 1 transaction.
- **Sảnh phòng công khai (`GET /api/v1/rooms/public`):** Vào phòng 1 chạm ngay từ trang chủ `/` và `/join`.
- **Bot AI thông minh (`POST/DELETE /api/v1/rooms/:id/bots`):** Lấp ghế trống cho cả Caro, Cờ Cá Ngựa, UNO và Mèo Nổ (kể cả phản ứng `play_nope`/`pass_nope`).
- **Anti-AFK Turn Timer & Auto-Finalize:** Đồng hồ lượt đồng bộ `serverNow`, tự rút bài/đánh an toàn khi hết giờ, tự chốt vòng khi hết `deadlineAt + 2.5s` hoặc khi 100% người chơi đã hoàn tất.
- **Game Juice:** Web Audio API thuần code (kèm nút tắt/bật trên header), biểu cảm nhanh realtime (`room:reaction` có rate limit), đếm ngược `3 → 2 → 1 → CHIẾN!`, tỉ số tích lũy `seriesScores` qua các ván rematch và Bục Vinh Danh Top 3 + Confetti.

---

## 3. Deploy Miễn Phí 0đ/tháng qua GitHub (Chơi Online Cùng Bạn Bè)

Kiến trúc Free 100%: **Supabase Free (500MB Postgres + Auth)** + **Render Free (Docker NestJS + Socket.IO, Singapore)** + **Vercel Free Hobby (Next.js App Router)**.

### Bước 1 — Push code lên GitHub

```bash
git status
git add .
git commit -m "feat: ThanhGaming Arena v2.0"
git push origin main
```

### Bước 2 — Tạo Database trên Supabase Free

1. Tạo project mới tại https://supabase.com (chọn region **Singapore** cho độ trễ thấp nhất tại Việt Nam).
2. Lấy 2 chuỗi kết nối Postgres:
   - `DATABASE_URL` (Transaction pooler cổng `6543`, thêm `?pgbouncer=true&connection_limit=5&pool_timeout=20`)
   - `DIRECT_URL` (Session pooler / Direct cổng `5432`, dùng cho migration)
3. Lấy `SUPABASE_URL` và `SUPABASE_PUBLISHABLE_KEY` (Anon key).

### Bước 3 — Deploy Backend (API + Socket.IO) trên Render Free

1. Vào https://render.com → **New** → **Blueprint** → chọn repo GitHub (Render tự đọc [render.yaml](render.yaml) và [Dockerfile.api](Dockerfile.api)).
2. Điền các biến môi trường: `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `FRONTEND_URL`, `ALLOWED_ORIGINS`, `CORS_ORIGINS` (trỏ tới domain Vercel của bạn), `COOKIE_DOMAIN` (domain Vercel, ví dụ `thanhgaming.vercel.app`). `GUEST_JWT_SECRET` được Render tự sinh ngẫu nhiên.
3. Render tự chạy `pnpm db:migrate:deploy` và mở server tại `https://<ten-app>.onrender.com` (health check: `/health/live`).

### Bước 4 — Deploy Web trên Vercel Free

1. Vào https://vercel.com → **Add New Project** → chọn cùng repo GitHub, đặt **Root Directory** = `apps/web`.
2. Điền Environment Variables:
   - `BACKEND_API_ORIGIN=https://<ten-app>.onrender.com` (để Next.js Rewrite `/api/v1/*` giữ cookie khách first-party mượt trên iPhone Safari!)
   - `NEXT_PUBLIC_WS_URL=https://<ten-app>.onrender.com`
   - `NEXT_PUBLIC_SOCKET_URL=https://<ten-app>.onrender.com`
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_APP_URL`
3. Deploy xong là bạn có thể mở link gửi bạn bè chơi ngay!

> **Mẹo giữ Render Free thức 24/7 (tùy chọn):** Render Free sẽ tạm ngủ sau 15 phút không có traffic (lần đầu mở lại đã có **Cold-Start Wakeup Banner** tự đợi 30–50s và kết nối lại). Nếu muốn thức ngay tức thì, tạo 1 cron miễn phí trên `cron-job.org` hoặc `UptimeRobot` gọi `GET https://<ten-app>.onrender.com/health/live` mỗi **12 phút**.

---

## 4. Cài đặt & Chạy Local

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
