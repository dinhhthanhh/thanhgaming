import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthPanel } from '@/features/auth/auth-panel';
import { getWebEnv } from '@/lib/env';

export const metadata: Metadata = {
  title: 'Tài khoản & Định danh — ThanhGaming Arena',
};

export default function AuthPage() {
  const { isSupabaseConfigured } = getWebEnv();

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Tài khoản &amp; Định danh Người chơi
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Quản lý hồ sơ người chơi, đăng nhập tài khoản Host để mở phòng thi đấu hoặc kiểm tra phiên
          Guest hiện tại.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-400">
            Đang tải trình quản lý phiên...
          </div>
        }
      >
        <AuthPanel isSupabaseConfigured={isSupabaseConfigured} />
      </Suspense>
    </main>
  );
}
