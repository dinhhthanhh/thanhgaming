import { Gamepad2, KeyRound, PlusCircle, UserCircle2 } from 'lucide-react';
import Link from 'next/link';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d16]/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 ring-1 ring-indigo-400/40">
            <Gamepad2 className="h-5 w-5 text-indigo-300" />
          </div>
          <div>
            <span className="text-sm font-bold tracking-tight text-white sm:text-base">
              ThanhGaming Arena
            </span>
            <span className="ml-2 hidden rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300 md:inline-block">
              M1 Identity &amp; Room
            </span>
          </div>
        </Link>

        <nav
          aria-label="Điều hướng chính"
          className="flex items-center gap-1.5 text-xs font-medium sm:gap-2.5 sm:text-sm"
        >
          <Link
            href="/join"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
          >
            <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
            <span>Vào phòng</span>
          </Link>

          <Link
            href="/rooms/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-2 font-semibold text-white shadow-sm transition hover:bg-indigo-400"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            <span>Tạo phòng</span>
          </Link>

          <Link
            href="/auth"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2 text-slate-300 transition hover:border-slate-700 hover:text-white"
          >
            <UserCircle2 className="h-4 w-4 text-indigo-300" />
            <span className="hidden sm:inline">Tài khoản</span>
          </Link>
        </nav>
      </div>
    </header>
  );
}
