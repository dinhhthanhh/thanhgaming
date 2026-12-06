---
title: "ĐẶC TẢ SẢN PHẨM VÀ KỸ THUẬT"
subtitle: "MINI-GAME TOURNAMENT PLATFORM — PRD, SYSTEM ARCHITECTURE, DATABASE, API, REALTIME VÀ ROADMAP"
date: "06/12/2026"
---

## Mục lục

**Tóm tắt quyết định** — mục tiêu 100 CCU, stack đề xuất và các giới hạn MVP.

**Phần A — Product Requirements Document (PRD)** — tầm nhìn, người dùng, vai trò, chế độ thi đấu, user journey, yêu cầu chức năng, Game Module System, scoring và state machine.

**Phần B — System Architecture** — kiến trúc logic, module frontend/backend, repository layout, data flow, realtime, deployment, database, API và bảo mật.

**Phần C — Non-functional Requirements & Acceptance** — hiệu năng, tiêu chí nghiệm thu, test strategy.

**Phần D — Roadmap triển khai** — milestone, release scope, rủi ro, checklist vận hành.

Tài liệu bổ sung đi kèm: `database/schema.sql`, `api/API_SPEC.md`, `api/openapi.yaml`, `realtime/REALTIME_EVENTS.md`, `agent/AGENTS.md`, `tests/LOAD_TEST_PLAN.md`.

# ĐẶC TẢ SẢN PHẨM VÀ KỸ THUẬT (PRD + SYSTEM DESIGN)

## 0. Tóm tắt quyết định

Nền tảng cho phép người dùng **chọn loại hình chơi trước**, sau đó tạo phòng và chọn một hoặc nhiều game tương thích với loại hình đó. MVP có ba loại hình độc lập: **Đối kháng (head_to_head)**, **Loại dần (elimination)** và **Thi đấu tính điểm (score_attack)**. Mỗi loại hình có engine, luật, cách xác minh kết quả và giao diện thiết lập riêng.

### Các lựa chọn đầu vào đã chốt

| Quyết định | Giá trị |
|---|---|
| Mục tiêu đồng thời MVP | 100 người/kết nối đồng thời trên toàn hệ thống |
| Mini game | Both: game mẫu + builder cấu hình/template; mở rộng builder về sau |
| Cách tham gia | Hybrid: Host có tài khoản; Player Guest hoặc tài khoản |
| Backend | Chọn phương án tối ưu cho dễ phát triển và mở rộng |

### Kiến trúc được đề xuất

- **Frontend:** Next.js App Router + React + TypeScript + Tailwind CSS + shadcn/ui.
- **Game runtime:** Phaser 3 + TypeScript cho game 2D; game dạng câu hỏi/form có thể dùng React/DOM. Mỗi game khai báo loại hình chơi và format người tham gia tương thích.
- **Backend:** NestJS (Node.js + TypeScript), REST API và Socket.IO Gateway trong cùng một ứng dụng backend dạng modular monolith.
- **Database:** Supabase PostgreSQL; Prisma ORM và migration có version.
- **Authentication:** Supabase Auth cho tài khoản thật; API phát hành guest session token cho khách.
- **Realtime:** Socket.IO kết nối trực tiếp tới NestJS API server. Không dùng Supabase Realtime làm gameplay transport chính ở MVP. Board/card game đối kháng dùng state authoritative trên server và action-based events; không đồng bộ frame.
- **Cache/scale-out:** chưa dùng Redis lúc đầu; bổ sung Redis Adapter, sticky sessions và/hoặc tách realtime service khi cần nhiều API instance.
- **Deploy:** frontend có thể lên Vercel/Cloudflare Pages; API + Socket.IO phải chạy trên môi trường hỗ trợ tiến trình dài hạn và WebSocket (Docker/VPS/container service). PostgreSQL dùng dịch vụ managed.

Đây là **modular monolith**, không phải microservices. API và Socket.IO chạy trong một backend deployable duy nhất để giảm độ phức tạp vận hành. Các module bên trong phải có ranh giới rõ để tách dịch vụ sau này nếu thực sự cần.

---

# PHẦN A — PRODUCT REQUIREMENTS DOCUMENT (PRD)

## 1. Tầm nhìn sản phẩm

### 1.1 Vấn đề cần giải quyết

Người tổ chức sự kiện muốn tạo một cuộc thi online có thể:
- Tạo phòng riêng/công khai và chia sẻ mã tham gia.
- Chọn game có sẵn, cấu hình luật, thời gian, cách tính điểm.
- Tổ chức đấu cá nhân, đấu đội hoặc thi đông người.
- Xây chuỗi nhiều vòng, mỗi vòng dùng game khác nhau.
- Tự động chấm điểm, xếp hạng, loại người không đủ điều kiện và chuyển người vượt qua sang vòng sau.
- Theo dõi trạng thái cuộc thi và xử lý các tình huống mất kết nối, nộp muộn, hòa điểm hoặc vi phạm.

### 1.2 Mục tiêu sản phẩm

1. Host có thể tạo và cấu hình một giải đấu mà không cần can thiệp code.
2. Player có thể tham gia nhanh bằng mã phòng, không bắt buộc đăng ký tài khoản.
3. Engine giải đấu không phụ thuộc vào logic riêng của từng mini game.
4. Việc tính điểm, xếp hạng và loại người có kết quả nhất quán, có thể kiểm tra/audit.
5. MVP chịu được mục tiêu kiểm thử 100 kết nối đồng thời; thiết kế không khóa đường mở rộng.

### 1.3 Không phải mục tiêu của MVP

- Không xây game 3D hoặc game realtime hành động phức tạp.
- Không cho người dùng tải lên và thực thi mã JavaScript tùy ý.
- Không xây voice/video call, streaming, chat cộng đồng quy mô lớn.
- Không có ví tiền, cá cược, mua bán vật phẩm hoặc hệ thống giải thưởng tiền mặt.
- Không đảm bảo chống gian lận tuyệt đối cho game chạy trên trình duyệt; MVP chỉ triển khai kiểm tra hợp lý và xác thực kết quả ở mức phù hợp từng game.
- Không yêu cầu microservices, Kubernetes, Redis hoặc multi-region ngay ở MVP.

## 2. Đối tượng sử dụng và vai trò

### 2.1 Vai trò nền tảng

| Vai trò | Phạm vi | Quyền chính |
|---|---|---|
| Super Admin | Toàn nền tảng | Quản lý admin, tài khoản, game catalog, cấu hình hệ thống, khóa tài khoản/phòng, xem audit và xử lý khiếu nại |
| Admin | Toàn nền tảng theo phạm vi được cấp | Quản lý người dùng/phòng/game được phân quyền; không tự nâng quyền hoặc thay đổi cấu hình bảo mật cốt lõi |
| User | Toàn nền tảng | Tạo phòng khi đăng nhập, quản lý hồ sơ, xem lịch sử của mình |

### 2.2 Vai trò trong từng phòng

| Vai trò | Quyền trong phòng |
|---|---|
| Owner/Host | Toàn quyền điều phối phòng và giải đấu; chỉnh cấu hình khi chưa khóa; bắt đầu/tạm dừng/tiếp tục/kết thúc vòng; phân quyền co-host/referee; kick/ban thành viên |
| Co-host | Quyền quản lý phòng do Owner cấp; mặc định không được chuyển quyền sở hữu hoặc xóa phòng |
| Referee | Theo dõi trận, xử lý báo cáo, đánh dấu sự cố và thực hiện hành động được cấp; không thay luật đang chạy |
| Player | Sẵn sàng, chơi game, nộp kết quả, xem kết quả và khiếu nại |
| Spectator | Chỉ xem sảnh, tiến độ và bảng xếp hạng; không gửi kết quả, không tham gia trận |

**Nguyên tắc RBAC:** quyền Owner/Co-host/Referee là quyền theo từng phòng, không phải vai trò cố định toàn hệ thống. Một user có thể là Host ở phòng A và Player ở phòng B.

### 2.3 Guest và tài khoản

- Host bắt buộc đăng nhập bằng Supabase Auth (email/password hoặc OAuth Google ở giai đoạn đầu).
- Player được chọn Guest hoặc đăng nhập.
- Guest nhập nickname và mã phòng; nếu phòng đặt mật khẩu thì phải nhập mật khẩu.
- Backend tạo `player` record và guest token có thời hạn. Token phải được lưu theo cơ chế an toàn, ưu tiên cookie `HttpOnly`, `Secure`, `SameSite` khi frontend/API cùng site; không lưu token dài hạn trong localStorage.
- Guest có thể khôi phục phiên bằng cookie còn hiệu lực. Có thể bổ sung recovery code dùng một lần ở phiên bản sau.
- Guest có thể nâng cấp/liên kết với tài khoản thật; thao tác link phải xác minh tài khoản và chống chiếm phiên.
- Guest không được tạo phòng, trở thành Host hoặc sử dụng quyền quản trị.

## 3. Ba loại hình chơi và mô hình tạo phòng (luồng chuẩn)

### 3.1 Phân biệt loại hình chơi và format người tham gia

Người dùng **không chọn 1v1/2v2 trước rồi mới chọn kiểu giải**. Họ chọn một trong ba **loại hình chơi cấp cao** trước. Sau đó game catalog chỉ hiển thị những game tương thích.

| `playMode` | Tên hiển thị | Bản chất | Kiểu kết quả |
|---|---|---|---|
| `head_to_head` | Đối kháng | Người chơi/đội đối đầu trực tiếp trong một match | Thắng/thua/hòa, trạng thái bàn chơi, điểm match |
| `elimination` | Loại dần | Mỗi người tự hoàn thành một thử thách; xếp hạng để chọn người đi tiếp | Hoàn thành, thời gian, số lỗi/số bước, DNF |
| `score_attack` | Thi đấu tính điểm | Mỗi người chơi trong thời lượng cố định; xếp theo điểm | Điểm, thời gian sống/hoàn thành, combo hoặc metric phụ |

`participantFormat` là trục riêng, không đồng nghĩa `playMode`:

| `participantFormat` | Ý nghĩa | Ví dụ |
|---|---|---|
| `solo` | Một người chơi một phiên độc lập | Pikachu, Sudoku, Flappy Bird |
| `one_vs_one` | Hai người đối đầu | Cờ vua, cờ tướng, caro |
| `two_vs_two` | Hai đội, mỗi đội hai người | Đấu đội theo game hỗ trợ |
| `free_for_all` | Nhiều người cùng một trận | Một số game bàn/party game |
| `team_vs_team` | Nhiều người mỗi đội | Game đội hình mở rộng về sau |

Một game có thể hỗ trợ nhiều format, nhưng phải khai báo rõ `minPlayers`, `maxPlayers`, số đội, số người mỗi đội và luật ghép trận. Không được mặc định tất cả game đối kháng chỉ hỗ trợ 1v1 hoặc 2v2. FFA như UNO/cờ cá ngựa/cờ tỷ phú có thể có 2–6 side tùy game manifest; `match_sides.side_no` không bị hard-code chỉ hai side, nhưng server vẫn giới hạn số side theo game version.

### 3.2 Danh mục game theo loại hình

Danh sách sau là **định hướng catalog**, không có nghĩa tất cả game đã được triển khai trong MVP.

**A. Đối kháng — `head_to_head`**

| Game | Format dự kiến | Cách chơi / kết quả | Ưu tiên phát triển |
|---|---|---|---|
| Cờ caro | 1v1 | Hai người lần lượt đánh; server kiểm tra nước đi và thắng/hòa | P0 — game đối kháng mẫu |
| Cờ vua | 1v1 | Luật cờ vua đầy đủ, lượt đi, chiếu bí/hòa | P1 |
| Cờ tướng | 1v1 | Luật cờ tướng, trạng thái bàn và lượt đi authoritative | P2 |
| UNO | 2–4 người, FFA | Lượt đánh bài, luật lá bài, người thắng | P2 |
| Cờ cá ngựa | 2–4 người, FFA hoặc team nếu luật cho phép | Tung xúc xắc, di chuyển quân, về đích | P2 |
| Cờ tỷ phú | 2–6 người, FFA | Lượt chơi, tài sản, giao dịch, điều kiện thắng | P2 |
| Cờ vây | 1v1 | Đặt quân, luật bắt quân/đếm điểm | P2 |
| Cờ úp | 1v1 | Biến thể cờ tướng với quân úp, cần luật riêng | P2 |
| Bắn thuyền | 1v1 | Hai bàn riêng, lượt bắn, xác minh trúng/trượt | P1/P2 |

Đối kháng có thể là turn-based (cờ, bài, bàn cờ) hoặc realtime action ở tương lai. MVP ưu tiên **turn-based**. Backend giữ trạng thái trận authoritative, kiểm tra từng action, lượt đi, timeout và winner. `match_sides` hỗ trợ N side để phục vụ FFA; với 1v1/2v2 thì một match có đúng hai side. Client chỉ gửi ý định hành động, không gửi state cuối để server tin trực tiếp.

**B. Loại dần — `elimination`**

| Game | Metric xếp hạng gợi ý | Xác minh kết quả |
|---|---|---|
| Ghép hình / Sliding Puzzle | solved desc → elapsed_ms asc → moves asc | Board seed + chuỗi bước hợp lệ hoặc verifier giải bài |
| Pikachu | completed desc → elapsed_ms asc → mistakes asc | Seed board + kiểm tra nước ghép theo luật |
| Sudoku | solved desc → elapsed_ms asc → mistakes asc | Puzzle/answer key phía server; server kiểm tra lời giải |
| Escape / Escape room | objective_count desc → completed desc → elapsed_ms asc | Objective và state transition được xác minh theo nhiệm vụ |
| Water Sort | solved desc → elapsed_ms asc → moves asc | Seed puzzle + replay/validator trạng thái chai |
| Minesweeper | win desc → elapsed_ms asc → mistakes/lives desc | Board seed phía server; xác minh mở ô và trạng thái cuối |

Mỗi participant chơi một phiên riêng. Host thiết lập thời gian, độ khó, số lượt, tiêu chí xếp hạng và điều kiện đi tiếp (`top_n`, `top_percent`, `min_score`, `all_completed`). Không ghép cặp ở loại hình này trừ khi sản phẩm sau này có chế độ relay đặc biệt.

**C. Thi đấu tính điểm — `score_attack`**

| Game | Metric xếp hạng gợi ý | Lưu ý |
|---|---|---|
| Block Blast | score desc → lines/cascade desc → server_received_at asc | Cần xác minh chuỗi đặt block hoặc telemetry/replay hợp lý |
| Flappy Bird | score desc → survival_ms desc → server_received_at asc | Có thể xác minh qua event/replay; client-only score dễ bị sửa |

Mỗi participant có thời lượng hoặc số lượt cố định. Host chọn cách tổng hợp nếu có nhiều attempt: `best`, `sum` hoặc `average` (MVP mặc định `best`). Hết giờ, hệ thống đóng submission và xếp hạng. Điểm do client gửi chỉ là dữ liệu đầu vào; server phải validate theo verifier phù hợp, không coi là tuyệt đối chống gian lận.

### 3.3 Luồng tạo phòng bắt buộc: chọn loại hình trước

1. Host đăng nhập và bấm **Tạo phòng**.
2. Màn hình đầu tiên yêu cầu chọn một trong ba thẻ: **Đối kháng**, **Loại dần**, **Thi đấu tính điểm**. Chưa cho nhập game ở bước này.
3. Frontend gọi `GET /games?playMode=<selected>`; backend chỉ trả các game đã publish và tương thích với loại hình đó.
4. Host chọn một game cho phòng chơi nhanh, hoặc chọn nhiều game để tạo chuỗi stage cùng loại hình (ví dụ Loại dần: Xếp hình → Pikachu → Sudoku).
5. Host cấu hình game/format/luật theo manifest: ví dụ 1v1 cho Caro; số người tham gia, deadline và top 50% cho Pikachu; thời lượng và cách tổng hợp điểm cho Flappy Bird.
6. Host cấu hình thông tin phòng: tên, mô tả, public/private, mật khẩu, capacity, cho phép Guest/Spectator.
7. Màn hình Preview hiển thị game đã chọn, format, số vòng, luật, số người dự kiến qua vòng và các lỗi cấu hình.
8. Backend validate tương thích `playMode`–game–format–player limits, sau đó tạo room với `play_mode` cố định, tournament draft và các stage đã cấu hình.
9. Host mở đăng ký và chia sẻ mã/link phòng. Người chơi tham gia, sẵn sàng; Host bắt đầu.

**Quy tắc MVP:** một room/tournament chỉ có **một `playMode` xuyên suốt tất cả stage**. Ví dụ phòng Loại dần không được chèn một vòng Cờ caro đối kháng ở chung kết. Giải đấu liên loại hình (ví dụ loại dần 3 vòng rồi chung kết cờ 1v1) là tính năng P2, cần tournament orchestration hỗ trợ chuyển giữa các engine và participant format.

### 3.4 Engine và nguyên tắc xử lý theo từng loại hình

| Engine | Được dùng cho | Trách nhiệm chính |
|---|---|---|
| `MatchEngine` | `head_to_head` | Tạo match/sides, quản lý state authoritative, kiểm tra action/lượt, đồng hồ lượt, reconnect, timeout/forfeit, xác định winner/draw |
| `EliminationEngine` | `elimination` | Cấp puzzle/seed theo participant, quản lý attempts/deadline, validate completion, rank theo thời gian/lỗi/bước, DNF và qualify/eliminate |
| `ScoreEngine` | `score_attack` | Cấp attempt/time window, nhận metric/telemetry, validate score, aggregate attempts và xếp leaderboard |
| `TournamentOrchestrator` | Cả ba | Quản lý danh sách stage, registration, start/pause/finalize, quy tắc chuyển stage và kết quả chung |

Không dùng một quy trình submit điểm chung cho mọi game. Match game gửi **action** và nhận **authoritative state update**; elimination game gửi **completion proof/result**; score-attack game gửi **score attempt/telemetry**.

### 3.5 Giới hạn MVP và tính năng về sau

- MVP: mỗi room cố định một `playMode`; ưu tiên Caro làm đối kháng mẫu, Puzzle/Pikachu làm loại dần, Flappy Bird hoặc một score game làm tính điểm.
- Các game khác được đăng catalog ở trạng thái `coming_soon` hoặc ẩn, không được tạo stage trước khi game version được publish.
- P1: bổ sung game theo nhóm, template/rule presets và scoreboard nâng cao.
- P2: mixed-mode tournament, shared-world realtime, tự tạo game bằng DSL/block builder có sandbox. Không execute code tùy ý do người dùng upload.

## 4. User journeys chính

### 4.1 Host tạo phòng theo loại hình chơi

1. Host đăng nhập và bấm `Tạo phòng`.
2. Chọn `playMode`: `head_to_head`, `elimination` hoặc `score_attack`.
3. Frontend tải game catalog bằng filter `playMode`; chỉ hiển thị game version tương thích.
4. Host chọn một game (phòng chơi nhanh) hoặc nhiều game để tạo chuỗi stage trong cùng loại hình.
5. Với từng game, Host chọn `participantFormat` và cấu hình riêng: số người/trận, số đội, thời gian, độ khó, số lượt, scoring/advancement/tie-break.
6. Host nhập tên phòng, visibility, mật khẩu tùy chọn, capacity, Guest/Spectator policy.
7. Backend validate toàn bộ cấu hình, kiểm tra game published, playMode/format/player limits tương thích; tạo room đã khóa `play_mode`, owner membership, tournament draft và stages draft.
8. Host preview, mở registration, chia sẻ mã/link; người chơi tham gia qua Guest hoặc account.
9. Khi đủ người và thỏa điều kiện, Host khóa roster và bắt đầu.

UI phải thể hiện rõ wizard 4 bước: **(1) Chọn loại hình → (2) Chọn game → (3) Tùy chỉnh luật → (4) Thông tin phòng & tạo phòng**. Không đưa form tạo room chung trước lựa chọn playMode.

### 4.2 Player tham gia bằng Guest

1. Mở `/join` hoặc link `/{roomCode}`.
2. Nhập room code/mật khẩu (nếu có) và nickname.
3. Backend kiểm tra room status, capacity, guest policy, password và rate limit.
4. Backend tạo/lấy guest player, tạo room membership và cấp guest session.
5. Client kết nối Socket.IO, xác thực token, gửi `room:subscribe`.
6. Server trả `room:snapshot` đầy đủ để đồng bộ trạng thái hiện tại.
7. Player nhấn Ready; server cập nhật membership và broadcast trạng thái.

### 4.3 Chạy loại dần (`elimination`) hoặc thi đấu tính điểm (`score_attack`)

1. Host chọn stage đã cấu hình; backend kiểm tra stage type đúng với playMode và danh sách participant đã khóa.
2. Backend cấp session/attempt, seed/public config riêng theo participant, `started_at` và `deadline_at` theo server time.
3. Client chơi độc lập trên trình duyệt; server không nhận mouse-move/frame update.
4. Với `elimination`, client gửi completion proof/action log/lời giải theo verifier game; backend kiểm tra hợp lệ và ghi metrics như solved, elapsed_ms, moves, mistakes.
5. Với `score_attack`, client gửi score attempt và telemetry/replay cần thiết; backend validate, áp dụng attempt aggregation (`best`/`sum`/`average`) và ghi điểm.
6. Đến deadline hoặc khi đủ điều kiện đóng stage, backend ngừng nhận submission mới, chờ grace period nếu được cấu hình, rồi finalize.
7. Engine tương ứng tạo ranking deterministic; DNF/incomplete không được xếp trên kết quả hợp lệ trừ khi rule game quy định khác.
8. Tournament Orchestrator áp dụng advancement rule (top N/top %, min score/all completed), ghi qualified/eliminated trong transaction và mở stage kế tiếp.

Hai loại hình này đều có thể có hàng nghìn người tham gia nhưng không phải tạo hàng nghìn match 1v1. Mỗi người có một session riêng.

### 4.4 Chạy đối kháng (`head_to_head`)

1. Backend nhận roster và tạo match theo `participantFormat` (1v1, 2v2, FFA hoặc team format mà game khai báo).
2. Mỗi match có sides/teams, roster được khóa và game session scope `match`.
3. Với board/card game turn-based, server tạo state ban đầu authoritative và gửi snapshot công khai; secret state (ví dụ bài trên tay, vị trí tàu) chỉ gửi cho người chơi được phép xem.
4. Player gửi `match:action` kèm `expectedStateVersion` và `idempotencyKey`. Backend xác thực actor, lượt đi, luật game, thời gian và state version; action hợp lệ mới được commit.
5. Backend tăng state version và broadcast `match:state`/`match:turn:changed`; client không được tự quyết định winner hoặc gửi state mới để ghi đè.
6. Khi có điều kiện thắng/hòa, timeout, disconnect vượt grace period hoặc forfeit, MatchEngine chốt kết quả idempotent.
7. Với single-elimination, winner đi tiếp; nếu draw thì áp dụng tie-break/game phụ hoặc luật hòa đã cấu hình.

MVP ưu tiên turn-based game như Caro. Không đồng bộ 60 FPS qua WebSocket. Game realtime hành động/shared-world cần kiến trúc tick/authoritative simulation riêng và nằm ngoài MVP.

### 4.5 Kết nối lại

- Socket disconnect không đồng nghĩa người chơi bị loại ngay.
- Membership giữ trạng thái; presence chuyển `disconnected` sau grace period.
- Client reconnect với token hợp lệ, gọi REST snapshot và subscribe lại.
- Server trả trạng thái authoritative từ database/cache, không dựa vào client state cũ.
- Khi hết reconnect grace period, stage rule quyết định tiếp tục, DNF, forfeit hoặc loại.

## 5. Functional requirements

Mức ưu tiên: **P0** bắt buộc cho MVP, **P1** nên có sau MVP gần, **P2** tương lai.

### 5.1 Account, profile và session

| ID | Yêu cầu | Ưu tiên |
|---|---|---|
| FR-A01 | Đăng ký/đăng nhập Host bằng email/password và OAuth Google | P0 |
| FR-A02 | Tạo guest player bằng nickname | P0 |
| FR-A03 | Guest session có thời hạn, có thể reconnect | P0 |
| FR-A04 | Guest link/upgrade sang account | P1 |
| FR-A05 | Hồ sơ, avatar, lịch sử giải đấu | P1 |
| FR-A06 | Xóa/ẩn danh dữ liệu theo chính sách | P1 |

### 5.2 Room management

| ID | Yêu cầu | Ưu tiên |
|---|---|---|
| FR-R01 | Tạo phòng private/public/unlisted | P0 |
| FR-R02 | Sinh room code ngẫu nhiên, unique, dễ đọc | P0 |
| FR-R03 | Password optional; lưu hash Argon2id, không lưu plaintext | P0 |
| FR-R04 | Cấu hình max players, Guest, Spectator | P0 |
| FR-R05 | Join/leave/reconnect, ready state, presence | P0 |
| FR-R06 | Host kick/ban, co-host/referee | P0 |
| FR-R07 | Danh sách phòng công khai và lọc | P1 |
| FR-R08 | Chuyển Owner hoặc đóng phòng | P1 |

### 5.3 Game catalog và game modules

| ID | Yêu cầu | Ưu tiên |
|---|---|---|
| FR-G01 | Game catalog có metadata, version, icon, `supportedPlayModes`, formats và execution model | P0 |
| FR-G02 | Mỗi game có config schema, result schema và validation | P0 |
| FR-G03 | Host tùy chỉnh config qua form được sinh từ schema | P0 |
| FR-G04 | Game version bị pin khi stage được tạo/khóa | P0 |
| FR-G05 | Game module tách khỏi Tournament Engine | P0 |
| FR-G06 | Admin publish/disable game version | P1 |
| FR-G07 | Visual/logic rule builder bằng block an toàn | P2 |
| FR-G08 | Developer SDK để viết game plugin có kiểm tra | P2 |

### 5.4 Tournament builder

| ID | Yêu cầu | Ưu tiên |
|---|---|---|
| FR-T01 | Tạo một giải đấu trong một room | P0 |
| FR-T02 | Thêm/sửa/xóa/sắp xếp stage khi giải còn draft | P0 |
| FR-T03 | Mỗi stage chọn game tương thích với playMode cố định của room/tournament, participantFormat, duration và attempts | P0 |
| FR-T04 | Chọn top N, top %, min score hoặc winner | P0 |
| FR-T05 | Chọn tie-break policy | P0 |
| FR-T06 | Preview số người dự kiến qua vòng | P0 |
| FR-T07 | Validate cấu hình trước khi publish/start | P0 |
| FR-T08 | Pause/resume stage có lưu thời gian tạm dừng | P1 |
| FR-T09 | Duplicate tournament template | P1 |
| FR-T10 | Nhiều giải đấu cùng một room | P2; MVP giới hạn một giải/room |

### 5.5 Gameplay và scoring

| ID | Yêu cầu | Ưu tiên |
|---|---|---|
| FR-P01 | Đồng bộ countdown bằng server timestamp | P0 |
| FR-P02 | Cấp game session, seed và public config từ backend | P0 |
| FR-P03 | Submit result có idempotency key | P0 |
| FR-P04 | Validate kết quả theo game module | P0 |
| FR-P05 | Hết giờ có trạng thái timeout/DNF rõ ràng | P0 |
| FR-P06 | Một stage participant có số attempt giới hạn | P0 |
| FR-P07 | Leaderboard tạm thời và kết quả final | P0 |
| FR-P08 | `head_to_head` có MatchEngine và match result cho format được game hỗ trợ | P0 |
| FR-P09 | Replay/giải trình bằng event log chi tiết | P2 |

### 5.6 Admin/operations

| ID | Yêu cầu | Ưu tiên |
|---|---|---|
| FR-O01 | Admin quản lý user, room, game catalog | P0 |
| FR-O02 | Audit log cho hành động quan trọng | P0 |
| FR-O03 | Host xem thống kê số người và trạng thái stage | P0 |
| FR-O04 | Admin xem active connections và lỗi hệ thống | P1 |
| FR-O05 | Hệ thống báo cáo/appeal | P1 |

## 6. Game Module System và Game Builder

### 6.1 Phân biệt ba mức custom game

| Mức | Mô tả | Phạm vi |
|---|---|---|
| Level 1 — Configure | Chọn game đã có, cấu hình thời gian/độ khó/luật được whitelist | MVP |
| Level 2 — Template Builder | Chọn template, bật/tắt rule, chọn mục tiêu/độ khó/scoring/advancement bằng UI | P1 |
| Level 3 — Custom Game Builder | Tạo scene, logic, asset, rule bằng DSL/block editor/SDK có sandbox | P2, dự án lớn riêng |

Không cho phép user upload và execute JavaScript/HTML tùy ý. Custom game tương lai phải dùng DSL/block runtime có whitelist action, giới hạn tài nguyên và quy trình review/publish.

### 6.2 Game manifest chuẩn

Mỗi immutable game version phải khai báo ít nhất:

- `key`, `version`, `name`, `description`, `thumbnail`, `category`.
- `supportedPlayModes`: `head_to_head`, `elimination`, `score_attack`.
- `supportedFormats`: `solo`, `one_vs_one`, `two_vs_two`, `free_for_all`, `team_vs_team`.
- `minPlayers`, `maxPlayers`, `teamSize`, `teamCount` hoặc format constraints tương đương.
- `executionModel`: `server_authoritative_turn_based`, `server_authoritative_realtime`, `client_completion_verified`, `client_timed_verified`.
- `validationStrategy`: `server_authoritative`, `seeded_action_replay`, `deterministic_replay`, `plausibility_checks`.
- `configSchema`, `resultSchema`, `defaultConfig`, `scoringSchema`, `clientEntry`.
- `serverAdapter`/`matchAdapter`: validate config, create session, validate action/submission, normalize result và công bố public/private state.

Ví dụ cấu trúc manifest:

```ts
interface GameManifest {
  key: string;
  version: string;
  supportedPlayModes: PlayMode[];
  supportedFormats: ParticipantFormat[];
  minPlayers: number;
  maxPlayers: number;
  executionModel: GameExecutionModel;
  validationStrategy: ValidationStrategy;
  configSchema: JsonSchema;
  resultSchema: JsonSchema;
  defaultConfig: unknown;
}
```

Backend `GET /games?playMode=...` phải lọc theo `supportedPlayModes` và trạng thái published. Khi Host chọn format, server kiểm tra format nằm trong `supportedFormats` và số người nằm trong min/max; không tin filter phía client.

### 6.3 Ba adapter gameplay riêng

```ts
interface HeadToHeadGameModule<TState, TAction, TResult> {
  createInitialState(ctx: MatchContext): TState;
  validateAction(ctx: MatchContext, state: TState, action: TAction): ActionValidation<TState>;
  getPublicState(state: TState, viewer: ViewerContext): unknown;
  getOutcome(state: TState): MatchOutcome | null;
}

interface EliminationGameModule<TConfig, TProof, TResult> {
  createChallenge(ctx: ParticipantSessionContext): ChallengePayload;
  validateCompletion(ctx: ValidationContext, proof: TProof): Promise<ValidationResult<TResult>>;
  rankMetrics(result: TResult): NormalizedMetrics;
}

interface ScoreAttackGameModule<TConfig, TTelemetry, TResult> {
  createAttempt(ctx: ParticipantSessionContext): AttemptPayload;
  validateScore(ctx: ValidationContext, input: TTelemetry): Promise<ValidationResult<TResult>>;
  aggregateAttempts(results: TResult[], policy: 'best' | 'sum' | 'average'): TResult;
  rankMetrics(result: TResult): NormalizedMetrics;
}
```

TournamentOrchestrator không cần biết nội bộ luật Caro/Pikachu/Flappy Bird. Nó nhận `MatchOutcome` hoặc `NormalizedMetrics` chuẩn hóa và chịu trách nhiệm stage sequencing, ranking, advancement và audit.

### 6.4 Game catalog khởi đầu và mức ưu tiên

| Loại hình | Game | Trạng thái/ưu tiên | Cách xác minh |
|---|---|---|---|
| Đối kháng | Caro | P0 — game mẫu | Server-authoritative turn/action, luật thắng/hòa |
| Đối kháng | Cờ vua, cờ tướng, bắn thuyền | P1/P2 | Server validate action và state |
| Đối kháng | UNO, cá ngựa, tỷ phú, cờ vây, cờ úp | P2 | Adapter riêng cho luật/hidden state |
| Loại dần | Sliding Puzzle, Pikachu | P0 | Seeded board + replay/verifier |
| Loại dần | Sudoku, Water Sort, Minesweeper | P1 | Answer key/seed + solution validator |
| Loại dần | Escape | P2 | Objective/state-transition validator |
| Tính điểm | Flappy Bird | P0 prototype | Timed attempt + telemetry/replay plausibility |
| Tính điểm | Block Blast | P1 | Board/action replay hoặc validator |

Game chưa publish không xuất hiện trong danh sách tạo stage. Có thể hiển thị thẻ `Sắp ra mắt` trên trang thư viện, nhưng không được cho Host chọn tạo phòng.

### 6.5 Quy tắc chấm điểm chuẩn

- Không so sánh raw score giữa các game khác nhau.
- `elimination`: ưu tiên completion status, primary metric, secondary metrics và server receive time theo rule stage.
- `score_attack`: thường sort score desc, rồi metric phụ, rồi server receive time asc; Host chọn `best`/`sum`/`average` cho nhiều attempts.
- `head_to_head`: MatchEngine xác định win/draw/loss từ luật game; không quy đổi kết quả thành điểm client tự khai.
- Mọi comparator và tie-break phải deterministic, versioned và snapshot vào kết quả finalize.

## 7. Luật xếp hạng và chuyển vòng

### 7.1 Advancement rules được hỗ trợ

```json
{ "type": "top_percent", "value": 50, "minimum": 1, "maximum": null }
{ "type": "top_n", "value": 100 }
{ "type": "min_score", "value": 70 }
{ "type": "all_completed" }
{ "type": "winner_only" }
```

Tên field có thể thay đổi khi triển khai, nhưng semantics phải giữ nguyên và được validate bằng schema.

### 7.2 Quy tắc tính số người đi tiếp

- `top_percent`: `ceil(eligible_count * percent / 100)` rồi áp dụng min/max nếu có.
- `top_n`: chọn tối đa N người đủ điều kiện.
- `min_score`: tất cả người có điểm đạt ngưỡng; có thể thêm cap nếu Host cấu hình.
- `all_completed`: tất cả người có kết quả hợp lệ.
- `winner_only`: chỉ winner của từng match hoặc stage.
- Default tie policy: `strict_quota`; nếu bằng điểm tại cutoff thì áp dụng tie-break đã khai báo để giữ đúng quota.
- Có thể bổ sung `include_all_cutoff_ties` ở P1; khi bật số người đi tiếp có thể vượt quota.

### 7.3 Tie-break và trạng thái không hoàn thành

Thứ tự mặc định:
1. Người có submission hợp lệ được ưu tiên hơn DNF/timeout.
2. Primary score theo direction.
3. Secondary metrics theo thứ tự cấu hình.
4. Thời điểm server nhận submission sớm hơn.
5. Stable ID để bảo đảm kết quả deterministic.

Không có submission: `DNF` và không đủ điều kiện, trừ khi luật game quy định điểm mặc định. Disconnect không tự động là DNF trước khi hết grace period.

### 7.4 Ví dụ chuỗi 3.000 người

| Stage | Game | Eligible đầu vào | Advancement | Đầu ra dự kiến |
|---|---|---:|---|---:|
| 1 | Xếp hình | 3.000 | Top 50% | 1.500 |
| 2 | Pikachu | 1.500 | Top 50% | 750 |
| 3 | Quiz | 750 | Top 50% | 375 |
| 4 | Reaction | 375 | Top 50% | 188 (ceil) |
| 5 | Bracket 1v1 | 188 | Single elimination | 1 champion |

Ví dụ chỉ minh họa cách cấu hình. Số lượng thực tế phụ thuộc người nộp kết quả hợp lệ, tie-break và luật bye.

## 8. State machines và nghiệp vụ trạng thái

### 8.1 Room

`DRAFT → WAITING → RUNNING → FINISHED`  
Nhánh kết thúc khác: `CANCELLED`, `EXPIRED`.

- DRAFT: Host đang cấu hình.
- WAITING: cho phép tham gia/ready.
- RUNNING: ít nhất một stage đang chạy hoặc giải đang diễn ra.
- FINISHED: giải kết thúc.
- CANCELLED: Host/Admin hủy; phải ghi lý do.
- EXPIRED: quá hạn tự động dọn phòng không hoạt động.

### 8.2 Tournament

`DRAFT → REGISTRATION_OPEN → READY → RUNNING → COMPLETED`  
Nhánh khác: `CANCELLED`.

Không chỉnh sửa danh sách stage và rule đã khóa khi RUNNING, trừ hành động admin có audit và quy trình recovery riêng.

### 8.3 Stage

`DRAFT → READY → COUNTDOWN → RUNNING → CLOSING → COMPLETED`  
Nhánh khác: `PAUSED`, `CANCELLED`.

- COUNTDOWN: start time đã được xác lập.
- RUNNING: nhận attempt.
- CLOSING: không nhận submission mới sau deadline; đang finalize.
- PAUSED: chỉ khi feature pause được bật; phải lưu `paused_at`, `remaining_ms` hoặc accumulated pause duration.
- COMPLETED: kết quả đã commit và không đổi nếu không có appeal/admin correction có audit.

### 8.4 Attempt

`CREATED → STARTED → SUBMITTED → VALIDATED`  
Nhánh khác: `REJECTED`, `EXPIRED`, `ABANDONED`.

### 8.5 Các transaction bắt buộc

- Join room: lock room row, kiểm tra capacity, insert membership, chống race khi nhiều người join đồng thời.
- Start stage: lock stage, kiểm tra quyền/state/config, lock participant list, tạo sessions và scheduled start trong cùng transaction.
- Submit result: kiểm tra attempt state, deadline và idempotency; không cho duplicate result ghi đè.
- Finalize stage: lock stage, query validated results, calculate rank/qualification, insert stage_results, update participant status, tạo stage participants cho vòng kế tiếp hoặc tạo bracket; commit atomically.
- Adjudicate match: chỉ có một winner, idempotent theo match ID và command ID.

## 9. Phân quyền chi tiết

| Hành động | Super Admin | Admin | Host | Co-host | Referee | Player | Spectator |
|---|---:|---:|---:|---:|---:|---:|---:|
| Quản lý nền tảng | ✓ | Theo scope | — | — | — | — | — |
| Tạo phòng | ✓ | ✓ | ✓ (account) | — | — | — | — |
| Sửa cấu hình draft | ✓ | Theo scope | ✓ | Theo quyền | — | — | — |
| Bắt đầu/kết thúc stage | ✓ | Theo scope | ✓ | Theo quyền | Theo quyền | — | — |
| Kick/ban member | ✓ | Theo scope | ✓ | Theo quyền | Theo quyền | — | — |
| Nộp game result | — | — | Nếu Host cũng chơi | Nếu cũng chơi | Nếu cũng chơi | ✓ | — |
| Xem bảng xếp hạng | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ nếu public |
| Sửa kết quả đã chốt | Chỉ qua correction có audit | Không mặc định | Không | Không | Không | Không | Không |

Quyền trong API phải kiểm tra server-side theo `room_members`, `admin_roles` và resource scope. Ẩn nút ở frontend không phải biện pháp phân quyền.

---

# PHẦN B — SYSTEM ARCHITECTURE

## 10. Logical architecture

```mermaid
flowchart TB
  B[Browser: Player / Host / Admin] --> WEB[Next.js Web App]
  WEB -->|HTTPS REST| API[NestJS Modular Monolith]
  WEB <-->|WSS Socket.IO| RT[Socket.IO Gateway]
  API --> AUTH[Supabase Auth JWT verification]
  API --> DB[(Supabase PostgreSQL)]
  API --> ROOM[Room / Catalog / Identity Modules]
  RT --> ROOM
  API --> ORCH[Tournament Orchestrator]
  ORCH --> MATCH[MatchEngine - head_to_head]
  ORCH --> ELIM[EliminationEngine]
  ORCH --> SCORE[ScoreEngine]
  MATCH --> REG[Game Module Registry]
  ELIM --> REG
  SCORE --> REG
  MATCH --> DB
  ELIM --> DB
  SCORE --> DB
  ORCH --> DB
  API --> OBS[Logs / Metrics / Error Tracking]
  RT --> OBS
```

### 10.1 Quy tắc phân tầng

- `Room/Catalog`: chọn `playMode` trước, cung cấp game tương thích, membership, capacity, invitation và policy.
- `TournamentOrchestrator`: quản lý vòng, roster, lifecycle, ranking output và chuyển stage; không triển khai luật game.
- `MatchEngine`: authoritative turn-based match, action validation, state version, private/public state và adjudication.
- `EliminationEngine`: per-player challenge/session, completion proof, completion ranking, DNF và qualification.
- `ScoreEngine`: timed attempts, score validation/aggregation và score leaderboard.
- `Game Module Registry`: chỉ load game module/version được publish; adapter của từng game phải khớp `playMode`/format.
- `Socket.IO Gateway`: xác thực identity và quyền trước khi gọi domain command; không chứa luật game trực tiếp.

### 10.2 Vì sao chọn modular monolith

- Với mục tiêu MVP 100 CCU, tách microservices sẽ tăng chi phí phát triển, deploy và debug mà chưa đem lại lợi ích tương xứng.
- Một NestJS service phục vụ REST và Socket.IO, chia module theo domain/engine.
- Khi tải tăng có thể tách realtime gateway, worker finalize/leaderboard hoặc game-specific service sau khi đo bottleneck.

### 10.3 Vì sao không dùng Supabase Realtime làm gameplay transport chính

MVP cần backend xác thực quyền và xử lý command trước khi broadcast. Socket.IO gateway đặt cùng domain logic giúp kiểm soát command, room membership, ack, rate limit và server-side state. Supabase vẫn đảm nhiệm Auth/Postgres. Tránh có hai hệ thống realtime cùng giữ authoritative state.

## 11. Component architecture

### 11.1 Frontend apps/web

- Public pages: Home, Explore, Join Room, Game Library, Tournament Detail.
- Auth: Sign in, Sign up, OAuth callback.
- Player: Lobby, Game Runtime, Match View, Results, History.
- Host: Room Dashboard, Tournament Builder, Stage Editor, Participant Manager, Live Control.
- Admin: Overview, Users, Rooms, Game Catalog, Audit Logs.
- Shared: UI components, auth/session provider, Socket.IO client provider, contracts, error boundaries.

### 11.2 Backend modules

| Module | Trách nhiệm |
|---|---|
| AuthModule | Verify Supabase JWT, guest session, player identity |
| UsersModule | Profile và account link |
| RoomsModule | Create/join/leave/close room, membership, capacity |
| PresenceModule | Socket connections, online/disconnected, heartbeat |
| GamesModule | Game catalog, version, registry, config/result validation |
| TournamentsModule | Tournament builder, publish, registration |
| StagesModule | Stage state machine, start/pause/finalize, progression |
| MatchesModule / MatchEngine | Bracket/match construction, action validation, authoritative state, winner/draw/forfeit adjudication |
| EliminationEngine | Per-player challenge, completion verification, DNF and qualification |
| ScoreEngine | Timed attempts, score verification, attempt aggregation and leaderboard |
| AttemptsModule | Shared session/attempt persistence primitives; no generic gameplay rules |
| LeaderboardModule | Mode-aware ranking, pagination and snapshot |
| AdminModule | Platform controls |
| AuditModule | Immutable admin/host command log |
| RealtimeModule | Socket.IO gateway, authentication, room subscriptions, events |
| HealthModule | Health/readiness and metrics |

### 11.3 Game Runtime architecture

Frontend loads game modules through a registry keyed by immutable `game_key + version`. Game module chỉ nhận `publicSessionPayload`; không được nhận đáp án đúng, secret seed hoặc server validation secret. Không import code từ user-upload.

## 12. Repository layout đề xuất

```text
mini-game-platform/
├─ apps/
│  ├─ web/                      # Next.js
│  └─ api/                      # NestJS REST + Socket.IO
├─ packages/
│  ├─ contracts/                # Zod schemas, DTO, event types
│  ├─ game-sdk/                 # GameModule interfaces
│  ├─ games/
│  │  ├─ sliding-puzzle/
│  │  ├─ pikachu-matching/
│  │  └─ speed-quiz/
│  └─ config/                   # Shared lint/tsconfig
├─ prisma/
│  ├─ schema.prisma
│  └─ migrations/
├─ docs/                        # Copy of this specification set
├─ tests/
│  ├─ e2e/
│  ├─ integration/
│  └─ load/k6/
├─ infra/
│  ├─ docker/
│  └─ deploy/
├─ .env.example
├─ pnpm-workspace.yaml
├─ turbo.json
└─ README.md
```

Có thể dùng pnpm workspaces; Turborepo là tùy chọn. Không bắt buộc thêm nhiều package quản lý monorepo nếu gây phức tạp.

## 13. Data flow

### 13.1 Tạo phòng theo playMode

`Host → chọn playMode → GET /games?playMode=... → chọn game/format → cấu hình luật → POST /rooms(playMode) → tạo tournament/stages → preview/validate → lobby`

Backend phải kiểm tra `playMode` và mọi game version/participant format tương thích trước khi tạo hoặc publish phòng.

### 13.2 Join phòng

`Web → POST /rooms/join → validate code/password/capacity → create/get Player → insert room_member → issue session token → Socket handshake → room:subscribe → snapshot`

### 13.3 Bắt đầu stage

`Host command → Permission → Stage state validation → DB transaction → create sessions + scheduled_start_at → stage:countdown broadcast → stage:started broadcast`

### 13.4 Gameplay theo loại hình

- `head_to_head`: `Client match:action → auth/turn/stateVersion check → MatchEngine.validateAction → commit authoritative state + game_action_events → match:state broadcast`.
- `elimination`: `Client completion proof → idempotency/deadline check → EliminationEngine.validateCompletion → normalized metrics → stage result`.
- `score_attack`: `Client score/telemetry → deadline/idempotency check → ScoreEngine.validateScore + attempt aggregation → provisional leaderboard`.

### 13.5 Finalize

`Finalize command/worker → lock stage → select VALIDATED attempts → scoring comparator → insert stage_results → update participant statuses → create next stage participant/bracket → mark complete → broadcast stage:completed`

## 14. Realtime and consistency design

- REST là nguồn cho thao tác cấu hình, quản trị và truy vấn snapshot.
- Socket.IO là kênh command realtime và server push.
- Mọi command có `commandId` hoặc `idempotencyKey`; server ack thành công sau khi command được kiểm tra và commit.
- Server là nguồn authoritative cho room membership, timer, stage status, result status, ranking và winner.
- Client timer hiển thị dựa trên `serverNow`, `scheduledStartAt`, `deadlineAt`; không dùng client clock để xác định người nộp đúng hạn.
- Không broadcast toàn bộ leaderboard sau mỗi thao tác. Cập nhật theo debounce/batch hoặc chỉ broadcast snapshot tại mốc cấu hình.
- Presence heartbeat khoảng 25–30 giây; không ghi heartbeat từng lần vào PostgreSQL. Presence ngắn hạn giữ trong memory; chỉ persist trạng thái quan trọng.
- Sau reconnect, client luôn lấy room snapshot authoritative qua REST/Socket, không dựa vào event cũ.
- Ở MVP chỉ có một API instance nên Socket.IO in-memory adapter đủ. Khi chạy nhiều instance: thêm adapter phù hợp như Redis, cấu hình sticky session nếu long-polling được bật, và kiểm thử behavior. Redis Adapter không tự thay thế logic persistence/reconnect; application vẫn cần snapshot recovery.

## 15. Backend selection và deployment

### 15.1 Lựa chọn chính

**NestJS + Socket.IO + Prisma + Supabase PostgreSQL/Auth**.

Lý do:
- TypeScript xuyên suốt frontend/backend/contracts/game modules.
- NestJS modules/providers/guards phù hợp phân tách nghiệp vụ.
- Socket.IO hỗ trợ room broadcast, acknowledgement và fallback transport; thuận tiện với lobby/room.
- Prisma giúp schema và migration có version, dễ cho coding agent tạo code nhất quán.
- Supabase giảm công việc vận hành PostgreSQL và cung cấp Auth/OAuth.

### 15.2 Hạ tầng MVP

- Frontend: Vercel hoặc Cloudflare Pages.
- Backend: Docker container trên VPS/container service hỗ trợ WebSocket và process chạy liên tục.
- Database: Supabase PostgreSQL; đặt gần region backend.
- Object storage: Supabase Storage hoặc tương đương cho avatar/game asset tĩnh.
- Redis: không cần cho single instance MVP.
- Reverse proxy: Nginx/Caddy hoặc load balancer; giới hạn body size, rate limit, TLS và WebSocket upgrade.

Không đặt Socket.IO server vào một function serverless ngắn hạn nếu nền tảng đó không hỗ trợ kết nối WebSocket tồn tại lâu. Next.js có thể chạy dạng Node.js server hoặc Docker; frontend và realtime backend nên là hai deployment riêng.

### 15.3 Quy mô và mở rộng

| Giai đoạn | Kiến trúc | Việc cần làm |
|---|---|---|
| Dev | Local Docker + Supabase local/cloud dev | Không tối ưu sớm |
| MVP 100 CCU | 1 NestJS instance + Postgres managed | Load test, connection pooling, metrics |
| 300–500 CCU | Tăng CPU/RAM, tối ưu DB và broadcast | Kiểm tra memory/GC, event batching |
| 1.000+ CCU | Nhiều API/realtime instance + Redis adapter hoặc realtime service riêng | Sticky sessions, shared presence, queue, backpressure |
| 3.000+ CCU | Shard theo room/region, worker/queue, load balancer, game-specific optimization | Kiểm thử soak/burst/failure, capacity planning |

**Không đưa ra lời hứa rằng một cấu hình cụ thể chắc chắn chịu được một số CCU.** 100 CCU là tiêu chí nghiệm thu qua load test trên môi trường deploy đã chọn. Năng lực thật phụ thuộc payload, tần suất event, latency, DB pool, số room, game design và vùng địa lý.

## 16. Database design

Schema SQL trong `database/schema.sql` là baseline. Các nhóm dữ liệu chính:

- Identity: `players`, `admin_roles`.
- Game registry: `games`, `game_versions` (có `supported_play_modes`, `supported_formats`, `execution_model`, `validation_strategy`).
- Room: `rooms`, `room_members`.
- Tournament: `tournaments`, `tournament_stages`, `tournament_participants`, `stage_participants`.
- Teams/matches: `teams`, `team_members`, `matches`, `match_sides`.
- Gameplay: `game_sessions`, `game_action_events` (action log authoritative cho đối kháng), `game_attempts`, `stage_results`.
- Operations: `audit_logs`, `outbox_events`.

### 16.1 Quy ước dữ liệu

- Primary key dùng UUID.
- Thời gian lưu UTC (`timestamptz`); frontend hiển thị theo timezone người dùng.
- `rooms.play_mode` cố định từ lúc tạo phòng; tournament/stage phải cùng playMode ở MVP. `participant_format` khai báo solo/1v1/2v2/FFA/team.
- Điểm số dùng `numeric`, thời gian game dùng milliseconds integer. Match state dùng `state_version` để từ chối action cũ/replay.
- JSONB chỉ dùng cho game config/rules có schema được version và validate; không thay thế quan hệ cốt lõi.
- Không lưu token thô, password thô hoặc secret answer key trong payload client.
- Bảng kết quả final là dữ liệu audit; không update âm thầm sau khi finalize.
- Cần index các foreign key, lookup room code, status và leaderboard access path.

### 16.2 RLS và quyền database

- Không đưa `service_role`, DB password hoặc secret key vào frontend.
- Bật RLS trên bảng public được expose qua Supabase Data API; mặc định deny với `anon`/`authenticated` nếu client không cần truy cập trực tiếp.
- Mọi mutation quan trọng đi qua NestJS để kiểm tra RBAC và business rules.
- Backend dùng credential server-only, quyền tối thiểu cần thiết; không xem RLS là thay thế cho authorization ở API.
- Thêm automated tests kiểm tra policy allow/deny nếu frontend truy cập trực tiếp bảng nào.

## 17. API design

API đầy đủ được mô tả trong `api/API_SPEC.md` và `api/openapi.yaml`.

Nguyên tắc:
- Prefix `/api/v1`.
- REST cho CRUD/config/query; Socket.IO cho live commands và server push.
- JSON camelCase; timestamp ISO 8601 UTC.
- Pagination `limit` + `cursor` cho danh sách lớn; không tải 3.000 participants một lần nếu không cần.
- Các command thay đổi trạng thái hỗ trợ `Idempotency-Key` hoặc `commandId`.
- Error response thống nhất: `code`, `message`, `details`, `requestId`.
- Không trả password hash, guest token hash, private validation data hoặc answer key.

## 18. Game session, cheating và fairness

### 18.1 Tin cậy dữ liệu

Không tin `score`, `elapsedMs`, `isWinner` do client tự khai báo. Các giá trị đó chỉ là input cần kiểm tra.

- Server cấp `sessionId`, seed, version, deadline.
- Server lưu `started_at` và `deadline_at`.
- Submission gắn với attempt được cấp trước đó.
- Server kiểm tra deadline theo server receive time.
- Server validate schema, bounds, move/answer/action khi game hỗ trợ.
- Server normalize metrics và tự tính kết quả.
- Result bất thường chuyển `REJECTED`/`REVIEW` tùy chính sách, không tự động ban người chơi.

### 18.2 Fairness theo loại hình

- **Đối kháng:** server giữ authoritative state; client chỉ gửi action; mỗi action phải kiểm tra actor/lượt/stateVersion/game rules. Với game có hidden information, phân tách public state và player-private state.
- **Loại dần:** server cấp puzzle seed và answer/validator secret; xác minh solution hoặc action replay, tính elapsed time bằng server timestamps.
- **Thi đấu tính điểm:** client score/telemetry phải qua verifier/replay hoặc plausibility checks; ghi rõ mức tin cậy của game, không cam kết chống cheat tuyệt đối.

Game-specific examples:

- Speed Quiz: answer key chỉ ở backend; server chấm.
- Sliding Puzzle: backend sinh board/seed; kiểm tra chuỗi move hoặc trạng thái hoàn tất.
- Pikachu: xác minh luật nối hình/board state ở mức phù hợp. Không được dùng điểm client không kiểm chứng làm tiêu chí giải thưởng.
- Reaction test: không thể loại bỏ hoàn toàn lợi thế/giả lập từ client; dùng server challenge timing, giới hạn tốc độ request và chấp nhận đây là game giải trí chứ không phải thi đấu tiền thưởng.

### 18.3 Không xử lý gian lận bằng suy đoán

Ghi audit và trạng thái bất thường; Host/Referee/Admin có quy trình review. Không tự động loại chỉ dựa trên một tín hiệu yếu như tốc độ quá nhanh nếu không có bằng chứng game-specific.

## 19. Security, privacy và reliability

### 19.1 Security baseline

- HTTPS/WSS bắt buộc ngoài local.
- JWT verification ở backend; kiểm tra issuer, audience, expiry và signature. Cache JWKS hợp lý.
- Guest token có TTL, có revocation/rotation; token không được log.
- Password room hash Argon2id với salt; rate limit join/password attempts.
- Rate limit theo IP, account, player, room và event type.
- Validate toàn bộ request/event bằng Zod/DTO schema; giới hạn payload/array length/string length.
- CORS allowlist chính xác; CSP và security headers.
- Escape/render nickname như plain text; chống XSS.
- Upload asset phải giới hạn MIME/size, scan và không thực thi script.
- Secrets đặt ở secret manager/environment, không commit `.env`.
- Admin action và result correction phải có audit log.

### 19.2 Privacy

- Chỉ thu thập dữ liệu cần thiết: display name, avatar tùy chọn, email cho tài khoản.
- Guest không cần email.
- Có retention policy cho phòng hết hạn, guest session và raw submission.
- Có cơ chế xóa/ẩn danh dữ liệu cá nhân phù hợp chính sách triển khai.
- Không công khai email hoặc thông tin tài khoản trong leaderboard.

### 19.3 Reliability

- Health endpoints: `/health/live`, `/health/ready`.
- Graceful shutdown: ngừng nhận room create/join mới, đóng socket an toàn, cho client biết reconnect.
- PostgreSQL backup và kiểm tra restore định kỳ.
- Command/state changes có transaction + idempotency.
- Có runbook pause/cancel/recover stage.

## 20. Observability

Metrics bắt buộc:
- active WebSocket connections; connections theo room; connect/disconnect/reconnect rate.
- inbound/outbound events per second và payload bytes.
- Socket ack latency p50/p95/p99.
- REST latency p50/p95/p99 và error rate.
- DB pool utilization, query latency, slow query, connection count.
- số game submissions, rejected submissions, duplicate attempts.
- stage finalize duration, leaderboard rebuild duration.
- process CPU, memory, event-loop lag.

Logs dạng structured JSON và có `requestId`, `roomId`, `tournamentId`, `stageId`, `playerId` khi phù hợp. Không log credential, token hoặc đáp án đúng.

---

# PHẦN C — NON-FUNCTIONAL REQUIREMENTS & ACCEPTANCE

## 21. Performance targets cho MVP

Các chỉ tiêu sau là **mục tiêu nghiệm thu cần chứng minh bằng load test**, không phải cam kết hạ tầng mặc định:

| Chỉ tiêu | Mục tiêu |
|---|---|
| Active Socket.IO connections | 100 trong ít nhất 30 phút |
| Soak test | 100 CCU liên tục 30 phút, không tăng memory vô hạn |
| Burst join | 100 người join trong 60 giây, không vượt capacity và không tạo membership trùng |
| Command ack latency | p95 ≤ 500 ms trong môi trường test gần server |
| Broadcast countdown | p95 client nhận trong ≤ 1 giây từ mốc phát server trong test gần server |
| Finalize stage 100 người | ≤ 5 giây cho dataset test chuẩn, chưa gồm network/render |
| Result integrity | 0 kết quả được ack thành công bị mất; duplicate idempotency không tạo attempt mới |
| Recovery | Reconnect lấy được snapshot authoritative; không phụ thuộc event đã lỡ |
| Security | Không có user thường thực hiện được host/admin action qua REST hoặc socket |

Cần chạy test ở 150 CCU (1.5x mục tiêu) trước khi mở sự kiện thật để có headroom. Nếu không đạt, profile bottleneck và tối ưu, không chỉ tăng timeout.

## 22. Acceptance criteria theo tính năng

### Room
- Host tạo phòng, nhận room code không trùng.
- Sai mật khẩu không tiết lộ room private tồn tại hay không theo chính sách đã chọn.
- Khi gần đủ capacity, các lệnh join đồng thời không thể vượt quá `max_players`.
- Guest và account đều thấy nickname và status đúng.
- User không thuộc room không đọc được snapshot private.

### Tournament builder
- Stage có thứ tự ổn định; drag/drop reorder lưu thứ tự.
- Game config invalid bị từ chối cả frontend và backend.
- Không publish nếu stage thiếu game version, scoring rule hoặc advancement rule bắt buộc.
- Sau khi bắt đầu, config stage được khóa và thay đổi trái phép nhận 409/403.

### Stage and scoring
- 3.000 input minh họa 50% cho ra 1.500; 375 input top 50% cho ra 188 do ceil.
- Tie-break deterministic: chạy cùng dataset nhiều lần cho cùng thứ hạng.
- User submit hai lần cùng idempotency key chỉ có một result.
- Submission sau deadline bị reject/late theo đúng rule.
- DNF không được đưa vào qualified nếu rule không cho phép.
- Stage finalize có thể retry an toàn sau lỗi process.

### Match / bracket
- Số người lẻ được xử lý theo BYE rule, không tạo match thiếu side ngoài quy tắc.
- Một match chỉ có một winner final.
- 2v2 không cho player đồng thời nằm trong hai team ở cùng stage.
- Người đã bị loại không được tự nhập stage sau.

### Permissions
- Guest không tạo phòng và không dùng Host controls.
- Player không thể start/pause/finalize stage bằng cách tự gọi socket event.
- Referee chỉ làm được quyền đã được cấp.
- Mọi admin/host correction đều được ghi audit.

## 23. Test strategy

- Unit: score comparator, advancement rules, tie-break, bracket creation, stage state machine, game validators.
- Integration: PostgreSQL transactions, join race, stage start/finalize, idempotency, auth/RBAC.
- E2E: Playwright kiểm tra Host tạo giải, Guest join, ready, game play, result, elimination, next stage.
- Realtime: Socket.IO tests cho handshake, unauthorized commands, room isolation, reconnect and snapshot.
- Load: k6 WebSocket test 100 VUs, burst join, countdown fanout, submissions, reconnect storm; theo `tests/LOAD_TEST_PLAN.md`.
- Security: test SQL injection, XSS nickname, room code enumeration, brute-force password, token expiry/replay, unauthorized room ID access.

---

# PHẦN D — ROADMAP TRIỂN KHAI

## 24. Roadmap đề xuất

Ước lượng cho một developer full-time có nền tảng React/Node/SQL và sử dụng AI coding agent. Đây là dải ước lượng, cần cập nhật sau milestone đầu tiên.

| Milestone | Thời lượng | Deliverables | Definition of Done |
|---|---:|---|---|
| M0 — Foundation | 3–5 ngày | Monorepo, lint/typecheck, env, CI, DB local/dev, UI shell | App web/api chạy local; health endpoint; migration chạy sạch |
| M1 — Identity & Room | 1–1.5 tuần | Auth, Guest, profile, create/join room, room lobby, RBAC | Host tạo phòng; Guest/account join; kick/leave; permission tests |
| M2 — Realtime | 1 tuần | Socket auth, snapshot, presence, ready, reconnect | 100 socket smoke test; reconnect snapshot đúng |
| M3 — Game SDK & Engine adapters | 1.5–2 tuần | Registry/manifest; MatchEngine, EliminationEngine, ScoreEngine interfaces | Adapter contract test cho cả ba playMode |
| M4 — First games | 1.5–2 tuần | Caro (head_to_head), Puzzle + Pikachu (elimination), Flappy Bird prototype (score_attack) | Ít nhất một game chạy end-to-end ở mỗi playMode; ưu tiên 3–4 game tùy tiến độ |
| M5 — Tournament orchestration | 1.5–2 tuần | Stage builder, top N/%, tie-break, finalize, bracket/match progression | Chuyển vòng đúng cho elimination và winner progression cho head_to_head |
| M6 — Admin/Host UX | 1 tuần | Dashboards, live controls, leaderboard, audit | Host vận hành giải mà không cần SQL/admin console |
| M7 — Hardening | 1–2 tuần | Security, metrics, load tests, recovery, deploy | Đạt acceptance test 100 CCU và runbook sẵn sàng |

MVP khả dụng dự kiến khoảng **6–10 tuần** nếu làm full-time và không phát sinh game phức tạp. Nếu làm bán thời gian hoặc cần UI/game art riêng, thời gian có thể dài hơn. Không tính thời gian làm Game Builder tự do cấp độ 3.

## 25. Phạm vi từng release

### Release 0 — Technical prototype
- Một room.
- 10–20 người.
- Một mini game.
- Kết quả cơ bản và leaderboard.

### Release 1 — MVP
- Tài khoản Host + Guest Player.
- Room private/unlisted.
- Tạo phòng theo mode-first wizard, game catalog lọc theo playMode.
- Tối thiểu một game mẫu cho mỗi engine: Caro (đối kháng), Puzzle/Pikachu (loại dần), Flappy Bird prototype (tính điểm).
- Chuỗi nhiều stage trong cùng một playMode; không trộn mode trong MVP.
- Đối kháng turn-based 1v1 cơ bản; 2v2 và các board/card game khác mở rộng theo manifest.
- Admin/Host dashboard, audit, reconnect.
- Load target 100 CCU.

### Release 1.5
- Team assignment, improved bracket, referee permissions.
- Game Template Builder: lựa chọn preset và tham số trong whitelist.
- Duplicate tournament, export CSV, appeal flow.

### Release 2
- Block/DSL rule builder; SDK/plugin publishing cho developer được duyệt.
- Shared-world realtime games.
- Multi-instance Socket.IO + Redis adapter/queue.
- Mục tiêu 500–1.000+ CCU bằng load test.

### Release 3
- Scale theo room/region, sharding/event pipeline, 3.000+ CCU.
- Tournament templates public, user-created game templates có moderation.
- Advanced anti-cheat and replay.

## 26. Rủi ro và cách giảm thiểu

| Rủi ro | Mức độ | Giảm thiểu |
|---|---|---|
| Game custom quá rộng, scope trượt | Cao | Chốt Level 1 ở MVP; Level 2 sau; Level 3 tách release |
| Client khai gian điểm/thời gian | Cao | Server-issued session, server timestamps, game-specific validation |
| Stage finalize bị race/duplicate | Cao | Transaction, row lock, idempotency, unique constraints |
| 100 người join cùng lúc vượt capacity | Trung bình | Lock room row, unique membership, load test burst |
| Realtime disconnect gây mất trạng thái | Cao | Persist authoritative state; reconnect snapshot |
| Một game module phá lỗi toàn nền tảng | Trung bình | Module contract, error boundary, validation, version pin |
| Scope 2v2/shared-world quá lớn | Cao | MVP so điểm trên session riêng; shared world để sau |
| Phụ thuộc gói Free không ổn định | Cao | Tách frontend/backend; có budget vận hành; test deployed stack |

## 27. Quyết định kiến trúc chưa nên mở rộng sớm

- Không thêm Redis trước khi có số liệu bottleneck hoặc cần nhiều API instance.
- Không triển khai microservices/Kubernetes cho MVP.
- Không dùng database làm event bus cho mọi thao tác chuột.
- Không để game module thay đổi tournament state trực tiếp.
- Không lưu toàn bộ leaderboard ranking mỗi khi có một event; tính provisional cache và finalize snapshot.
- Không xây arbitrary user code execution.

## 28. Checklist trước sự kiện thật

- [ ] Chạy migration production và backup/restore test.
- [ ] Kiểm tra DNS, HTTPS, WSS, CORS, cookie và OAuth redirect.
- [ ] Chạy k6 100 CCU trong 30 phút và burst join.
- [ ] Test restart backend khi có room đang WAITING/RUNNING.
- [ ] Test Host mất kết nối và reconnect.
- [ ] Test 10% client reconnect đồng loạt.
- [ ] Test duplicate/late/invalid submissions.
- [ ] Kiểm tra rate limit và room password brute-force.
- [ ] Kiểm tra tất cả stage đã pin game version/config.
- [ ] Có admin/referee trực và runbook pause/cancel.
- [ ] Thông báo luật xử lý disconnect, DNF, tie và dispute cho người chơi.

## 29. Kết luận

Nên bắt đầu bằng một **nền tảng giải đấu cấu hình được**, không phải một hệ thống tạo game tự do. Kiến trúc Next.js + NestJS/Socket.IO + Supabase PostgreSQL/Auth đủ hợp lý cho MVP 100 CCU nếu được kiểm thử trên hạ tầng deploy thực tế. Game Module System và Tournament Engine là hai phần cần thiết kế độc lập ngay từ đầu; đây là điều giúp dự án có thể tăng số game và nâng quy mô người chơi mà không phải viết lại toàn bộ hệ thống.

---

# Tài liệu tham khảo kỹ thuật

Các tài liệu sau dùng làm điểm bắt đầu; khi triển khai, coding agent phải đối chiếu phiên bản stable và documentation hiện hành, không tự đoán API:

1. Next.js deployment: https://nextjs.org/docs/app/getting-started/deploying
2. NestJS documentation: https://docs.nestjs.com/
3. Socket.IO rooms: https://socket.io/docs/v4/rooms/
4. Socket.IO scaling/adapter: https://socket.io/docs/v4/adapter/
5. Socket.IO Redis adapter: https://socket.io/docs/v4/redis-adapter/
6. Supabase Auth architecture: https://supabase.com/docs/guides/auth/architecture
7. Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
8. Supabase Realtime limits: https://supabase.com/docs/guides/realtime/limits
9. Phaser documentation: https://docs.phaser.io/
10. k6 WebSocket testing: https://grafana.com/docs/k6/latest/using-k6/protocols/websockets/
