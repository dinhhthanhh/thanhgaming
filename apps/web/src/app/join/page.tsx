import type { Metadata } from 'next';
import { Suspense } from 'react';
import { JoinRoomForm } from '@/features/rooms/join-room-form';

export const metadata: Metadata = {
  title: 'Vào phòng thi đấu — ThanhGaming Arena',
};

export default function JoinRoomPage() {
  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Tham gia phòng thi đấu
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Nhập mã phòng do Host cung cấp. Hỗ trợ cả tài khoản đã đăng nhập và người chơi Khách
          (Guest) tức thì.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-400">
            Đang tải biểu mẫu vào phòng...
          </div>
        }
      >
        <JoinRoomForm />
      </Suspense>
    </main>
  );
}
