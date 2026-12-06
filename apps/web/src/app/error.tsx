'use client';

import { AlertTriangle, RotateCcw } from 'lucide-react';

export default function GlobalRouteError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-4 py-16">
      <div className="rounded-2xl border border-rose-500/30 bg-rose-950/20 p-6 sm:p-8">
        <div className="flex items-center gap-3 text-rose-300">
          <AlertTriangle className="h-6 w-6 shrink-0" />
          <h1 className="text-lg font-semibold">Không thể hiển thị trang</h1>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-300">
          {error.message || 'Đã xảy ra lỗi không mong muốn khi tải giao diện.'}
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-rose-500/20 px-4 py-2.5 text-sm font-medium text-rose-200 transition hover:bg-rose-500/30"
        >
          <RotateCcw className="h-4 w-4" />
          Thử tải lại
        </button>
      </div>
    </main>
  );
}
