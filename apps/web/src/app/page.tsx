import { ROOM_CREATION_WIZARD_STEPS } from '@thanhgaming/contracts';
import { ArrowRight, CheckCircle2, Gamepad2, Lock, Server, Users } from 'lucide-react';
import { ApiHealthPanel } from '@/components/api-health-panel';
import { ModeFirstExplorer } from '@/components/mode-first-explorer';
import { getWebEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default function LandingShellPage() {
  const webEnv = getWebEnv();

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#090d16]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 ring-1 ring-indigo-400/40">
              <Gamepad2 className="h-5 w-5 text-indigo-300" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-white sm:text-base">
                ThanhGaming Arena
              </span>
              <span className="ml-2 hidden rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300 sm:inline-block">
                M0 Foundation
              </span>
            </div>
          </div>

          <nav
            aria-label="Điều hướng trang chủ"
            className="flex items-center gap-4 text-xs font-medium text-slate-300 sm:gap-6 sm:text-sm"
          >
            <a href="#mode-first" className="transition hover:text-white">
              Loại hình chơi
            </a>
            <a href="#wizard-flow" className="transition hover:text-white">
              Luồng tạo phòng
            </a>
            <a href="#system-status" className="transition hover:text-white">
              Trạng thái hệ thống
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-16 px-4 py-10 sm:px-6 sm:py-16 lg:px-8">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-[#0d1424] to-indigo-950/40 p-6 sm:p-10 lg:p-12">
          <div className="max-w-3xl space-y-5">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Milestone M0 — Kiến trúc Monorepo, Contracts, Prisma &amp; Health Shell
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
              Nền tảng tổ chức giải đấu Mini-game trực tuyến theo chuẩn{' '}
              <span className="text-indigo-300">Mode-first</span>
            </h1>

            <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
              Chọn loại hình thi đấu trước (<strong>Đối kháng</strong>, <strong>Loại dần</strong>{' '}
              hoặc <strong>Thi đấu tính điểm</strong>), ghép chuỗi nhiều vòng đấu từ danh mục game
              tương thích và vận hành phòng thi đấu cho cả tài khoản lẫn khách mời (Guest) chỉ bằng
              mã phòng.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <a
                href="#mode-first"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-400"
              >
                Khám phá 3 loại hình chơi
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#system-status"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/80 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
              >
                Kiểm tra kết nối API
              </a>
            </div>
          </div>

          <div className="mt-10 grid gap-4 border-t border-slate-800/80 pt-8 sm:grid-cols-3">
            <div className="flex items-start gap-3">
              <Server className="mt-0.5 h-5 w-5 shrink-0 text-indigo-400" />
              <div>
                <p className="text-sm font-semibold text-white">Server-Authoritative</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  NestJS + Socket.IO giữ quyền quyết định thời gian, lượt đi, kết quả và xếp hạng
                  qua vòng.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Users className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <p className="text-sm font-semibold text-white">Tham gia Hybrid (100 CCU MVP)</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Host xác thực qua Supabase Auth; người chơi tham gia nhanh qua phiên Guest
                  HttpOnly hoặc tài khoản.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <p className="text-sm font-semibold text-white">Bất biến Mode-first</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  <code>playMode</code> và <code>participantFormat</code> tách trục độc lập, được
                  kiểm tra từ Zod contract tới PostgreSQL trigger.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Wizard 4 steps */}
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
                <div className="mt-4 border-t border-slate-800/80 pt-3 text-[11px] text-slate-500">
                  Triển khai nghiệp vụ ở M1 / M5
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Interactive Mode-first Explorer */}
        <section id="mode-first" className="scroll-mt-24 space-y-6">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Ba loại hình chơi &amp; Engine chuyên biệt
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Chọn từng loại hình bên dưới để xem Engine, kiểu vòng đấu (<code>stageType</code>),
              định dạng người tham gia và danh mục game dự kiến.
            </p>
          </div>

          <ModeFirstExplorer />
        </section>

        {/* Live System Status */}
        <section id="system-status" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Kiểm tra kết nối môi trường Local
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Đồng bộ trực tiếp với NestJS Health Module qua hợp đồng kiểu dữ liệu dùng chung{' '}
              <code>@thanhgaming/contracts</code>.
            </p>
          </div>

          <ApiHealthPanel
            apiBaseUrl={webEnv.apiBaseUrl}
            isSupabaseConfigured={webEnv.isSupabaseConfigured}
          />
        </section>
      </main>

      <footer className="border-t border-slate-800/80 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p>Mini-game Tournament Platform · Đặc tả v1.1 (Mode-first Architecture)</p>
          <p>Milestone M0 — Foundation · Sẵn sàng chuyển sang M1 (Identity &amp; Room)</p>
        </div>
      </footer>
    </div>
  );
}
