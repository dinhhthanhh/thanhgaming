# Prisma & PostgreSQL Migrations

## Trạng thái hiện tại

- `prisma/schema.prisma` ánh xạ đầy đủ 18 enum và 20 bảng nghiệp vụ từ `schema.sql`.
- Migration khởi tạo `prisma/migrations/20261206102500_init_foundation/migration.sql` đã được tạo và áp dụng thành công lên Supabase PostgreSQL, bao gồm toàn bộ bảng, chỉ mục (kể cả GIN index cho `supported_play_modes` / `supported_formats`), ràng buộc `CHECK`, 3 trigger bảo vệ bất biến `play_mode` (`trg_room_play_mode_immutable`, `trg_tournament_play_mode_match_room`, `trg_stage_game_compatibility`) và Row Level Security trên toàn bộ 20 bảng nghiệp vụ.

## Lệnh quản lý Migration

- Kiểm tra schema hợp lệ: `pnpm db:validate`
- Sinh lại Prisma Client: `pnpm db:generate`
- Áp dụng các migration đã có version (khuyến nghị trên Supabase Session Pooler / CI / Production): `pnpm db:migrate:deploy`
- Kiểm tra trạng thái đồng bộ migration: `node scripts/run-prisma.mjs migrate status`

> Lưu ý với Supabase: Khi thêm bảng hoặc cột mới ở các milestone tiếp theo, nếu chạy qua cổng Session Pooler `5432` không cấp quyền tạo shadow database phụ cho `prisma migrate dev`, hãy sinh SQL diff bằng `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`, rà soát file `migration.sql` trong thư mục version mới và áp dụng bằng `pnpm db:migrate:deploy`.
