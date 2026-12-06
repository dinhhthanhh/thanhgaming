import { ROOM_CREATION_WIZARD_STEPS } from '@thanhgaming/contracts';
import { ArrowRight, CheckCircle2, KeyRound, Lock, PlusCircle, Server, Users } from 'lucide-react';
import Link from 'next/link';
import { ApiHealthPanel } from '@/features/landing/api-health-panel';
import { ModeFirstExplorer } from '@/features/landing/mode-first-explorer';
import { getWebEnv } from '@/lib/env';

export default function LandingShellPage() {
  const { isSupabaseConfigured } = getWebEnv();

  return (
    <div className="min-h-screen">
      <main className="mx-auto max-w-6xl space-y-16 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-[#0d1424] to-indigo-950/40 p-6 sm:p-10 lg:p-12">
          <div className="max-w-3xl space-y-5">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Milestone M1 — Định danh Hybrid (Account + Guest) &amp; Quản trị Phòng Mode-first
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
              Nền tảng tổ chức giải đấu Mini-game trực tuyến theo chuẩn{' '}
              <span className="text-indigo-300">Mode-first</span>
            </h1>

            <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
              Chọn loại hình thi đấu trước (<strong>Đối kháng</strong>, <strong>Loại dần</strong>{' '}
              hoặc <strong>Thi đấu tính điểm</strong>), lọc danh mục game tương thích và mở sảnh
              phòng cho cả tài khoản lẫn khách mời (Guest) chỉ bằng mã phòng.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/rooms/new"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-400"
              >
                <PlusCircle className="h-4 w-4" />
                Tạo phòng thi đấu
                <ArrowRight className="h-4 w-4" />
              </Link>

              <Link
                href="/join"
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-200 transition hover:border-emerald-400/60 hover:bg-emerald-500/20"
              >
                <KeyRound className="h-4 w-4" />
                Tham gia bằng mã phòng
              </Link>
            </div>
          </div>

          <div className="mt-10 grid gap-4 border-t border-slate-800/80 pt-8 sm:grid-cols-3">
            <div className="flex items-start gap-3">
              <Server className="mt-0.5 h-5 w-5 shrink-0 text-indigo-400" />
              <div>
                <p className="text-sm font-semibold text-white">Server-Authoritative</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Mật khẩu phòng băm Argon2id, khóa hàng <code>FOR UPDATE</code> chống vượt sức chứa
                  và lưu vết kiểm toán quản trị.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Users className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <p className="text-sm font-semibold text-white">
                  Tham gia Hybrid (Account + Guest)
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Host xác thực qua Supabase Auth (JWKS ES256); người chơi vào nhanh bằng phiên
                  Guest <code>HttpOnly</code> cookie an toàn.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <p className="text-sm font-semibold text-white">Bất biến Mode-first</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  <code>playMode</code> và <code>participantFormat</code> tách trục độc lập, kiểm
                  tra xuyên suốt từ Zod contract tới PostgreSQL trigger.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="wizard-flow" className="scroll-mt-24 space-y-6">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Luồng tạo phòng chuẩn 4 bước
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Không mở biểu mẫu phòng chung trước khi chọn loại hình chơi; danh mục game luôn được
              lọc theo <code>playMode</code>.
            </p>
          </div>

          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROOM_CREATION_WIZARD_STEPS.map((step) => (
              <li
                key={step.key}
                className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/50 p-5"
              >
                <div>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-xs font-bold text-indigo-300 ring-1 ring-indigo-500/30">
                    {step.stepNumber}
                  </span>
                  <h3 className="mt-3 text-base font-semibold text-white">{step.titleVi}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">
                    {step.descriptionVi}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="mode-first" className="scroll-mt-24 space-y-6">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Ba loại hình chơi &amp; Engine chuyên biệt
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Chọn từng loại hình bên dưới để xem Engine, kiểu vòng đấu (<code>stageType</code>),
              định dạng người tham gia và khởi tạo phòng tương ứng.
            </p>
          </div>

          <ModeFirstExplorer />
        </section>

        <section id="system-status" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Trạng thái kết nối Hệ thống
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Kiểm tra trực tiếp sức khỏe API và kết nối cơ sở dữ liệu qua hợp đồng kiểu dùng chung{' '}
              <code>@thanhgaming/contracts</code>.
            </p>
          </div>

          <ApiHealthPanel isSupabaseConfigured={isSupabaseConfigured} />
        </section>
      </main>

      <footer className="border-t border-slate-800/80 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p>Mini-game Tournament Platform · Đặc tả v1.1 (Mode-first Architecture)</p>
          <p>Milestone M1 — Identity &amp; Room</p>
        </div>
      </footer>
    </div>
  );
}
