import { Gamepad2, KeyRound, PlusCircle, UserCircle2 } from 'lucide-react';
import Link from 'next/link';
import { SoundToggleButton } from './sound-toggle-button';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d16]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-1 px-2 py-2 sm:gap-3 sm:py-3 sm:px-6 lg:px-8">
        <Link
          aria-label="Trang chủ ThanhGaming"
          href="/"
          className="flex items-center gap-2.5 group"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500/30 to-fuchsia-500/20 ring-1 ring-indigo-400/40 transition group-hover:ring-indigo-300/70">
            <Gamepad2 className="h-5 w-5 text-indigo-300" />
          </div>
          <div className="hidden min-[440px]:block">
            <span className="text-sm font-extrabold tracking-tight text-white sm:text-base">
              ThanhGaming
            </span>
            <span className="ml-2 hidden rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200 md:inline-block">
              Đấu Trường Mini-Game
            </span>
          </div>
        </Link>

        <nav
          aria-label="Menu chính"
          className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold sm:gap-2.5 sm:text-sm"
        >
          <Link
            href="/join"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2 py-2.5 sm:px-3 text-emerald-200 transition hover:border-emerald-400/50 hover:bg-emerald-500/20"
          >
            <KeyRound className="hidden h-3.5 w-3.5 min-[365px]:block text-emerald-400" />
            <span>Vào phòng</span>
          </Link>

          <Link
            href="/rooms/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-2 py-2.5 sm:px-3.5 font-semibold text-white shadow-sm shadow-indigo-950/50 transition hover:bg-indigo-400"
          >
            <PlusCircle className="hidden h-3.5 w-3.5 min-[365px]:block" />
            <span>Tạo phòng</span>
          </Link>

          <SoundToggleButton />

          <Link
            href="/auth"
            aria-label="Hồ sơ"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 px-2 py-2.5 sm:px-3 text-slate-200 transition hover:border-slate-700 hover:text-white"
          >
            <UserCircle2 className="h-4 w-4 text-indigo-300" />
            <span className="hidden sm:inline">Hồ sơ</span>
          </Link>
        </nav>
      </div>
    </header>
  );
}
