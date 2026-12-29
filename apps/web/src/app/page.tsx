import { ROOM_CREATION_WIZARD_STEPS } from '@thanhgaming/contracts';
import { ArrowRight, Flame, KeyRound, PlusCircle, ShieldCheck, Trophy, Users } from 'lucide-react';
import Link from 'next/link';
import { ApiHealthPanel } from '@/features/landing/api-health-panel';
import { ModeFirstExplorer } from '@/features/landing/mode-first-explorer';
import { PublicRoomsBrowser } from '@/features/rooms/public-rooms-browser';
import { getWebEnv } from '@/lib/env';

export default function LandingShellPage() {
  const { isSupabaseConfigured } = getWebEnv();

  return (
    <div className="min-h-screen">
      <main className="mx-auto max-w-6xl space-y-14 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-indigo-500/20 bg-gradient-to-br from-slate-900 via-[#0e1528] to-indigo-950/60 p-6 sm:p-10 lg:p-12">
          <div className="max-w-3xl space-y-5">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3.5 py-1 text-xs font-semibold text-indigo-200">
              <Flame className="h-3.5 w-3.5 text-amber-400" />
              Mở phòng cực nhanh · Vào chơi ngay không cần tạo tài khoản
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-5xl">
              Tổ chức giải đấu <span className="text-indigo-300">Mini-Game</span> cùng bạn bè chỉ
              trong vài giây
            </h1>

            <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
              Tự tay mở giải <strong>Đối kháng trực tiếp</strong>, <strong>Vượt ải loại dần</strong>{' '}
              hoặc <strong>Đua điểm cao</strong>. Gửi mã phòng cho cả nhóm cùng vào tranh tài trực
              tiếp ngay trên trình duyệt!
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/rooms/new"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-950/50 transition hover:bg-indigo-400"
              >
                <PlusCircle className="h-4 w-4" />
                Tạo giải đấu mới
                <ArrowRight className="h-4 w-4" />
              </Link>

              <Link
                href="/join"
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-5 py-3 text-sm font-bold text-emerald-200 transition hover:border-emerald-400/60 hover:bg-emerald-500/25"
              >
                <KeyRound className="h-4 w-4" />
                Nhập mã vào phòng
              </Link>
            </div>
          </div>

          <div className="mt-10 grid gap-4 border-t border-slate-800/80 pt-8 sm:grid-cols-3">
            <div className="flex items-start gap-3">
              <Users className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <p className="text-sm font-bold text-white">Vào phòng siêu tốc</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Bạn bè chỉ cần nhập mã phòng và đặt biệt danh là vào sảnh chờ ngay lập tức.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Trophy className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <p className="text-sm font-bold text-white">Đấu nhiều vòng kịch tính</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Tự động xếp bảng điểm, chọn người đi tiếp qua từng vòng cho tới khi tìm ra nhà vô
                  địch.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-indigo-400" />
              <div>
                <p className="text-sm font-bold text-white">Công bằng cho mọi người</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Mọi nước đi và thời gian về đích đều được chấm tự động, chống ăn gian điểm số.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Live Public Rooms Browser */}
        <PublicRoomsBrowser />

        {/* 3 Play Modes Explorer */}
        <section id="mode-first" className="scroll-mt-24 space-y-5">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Chọn kiểu thi đấu bạn thích
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Mỗi phòng chơi theo một kiểu thi đấu xuyên suốt để mọi người dễ nắm luật và so tài.
            </p>
          </div>

          <ModeFirstExplorer />
        </section>

        {/* 4 Simple Steps */}
        <section id="wizard-flow" className="scroll-mt-24 space-y-5">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              4 bước mở giải đấu cực dễ
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Ai cũng có thể làm Chủ phòng và điều khiển giải đấu gọn gàng ngay trên điện thoại hoặc
              máy tính.
            </p>
          </div>

          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROOM_CREATION_WIZARD_STEPS.map((step) => (
              <li
                key={step.key}
                className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5"
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-xs font-bold text-indigo-300 ring-1 ring-indigo-500/30">
                  {step.stepNumber}
                </span>
                <h3 className="mt-3 text-base font-bold text-white">{step.titleVi}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {step.descriptionVi}
                </p>
              </li>
            ))}
          </ol>
        </section>

        {/* Compact Server Status Bar */}
        <section aria-label="Trạng thái máy chủ">
          <ApiHealthPanel isSupabaseConfigured={isSupabaseConfigured} />
        </section>
      </main>

      <footer className="border-t border-slate-800/80 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p>ThanhGaming Arena — Đấu trường Mini-Game trực tuyến cùng bạn bè</p>
          <p>Chơi vui · Công bằng · Kết nối tức thì</p>
        </div>
      </footer>
    </div>
  );
}
