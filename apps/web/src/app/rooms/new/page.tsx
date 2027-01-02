import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CreateRoomWizard } from '@/features/rooms/create-room-wizard';

export const metadata: Metadata = {
  title: 'Tạo giải đấu mới — ThanhGaming',
};

export default function NewRoomPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-5 sm:space-y-6 sm:py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
          Tạo phòng chơi
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Chọn kiểu chơi, đặt tên phòng và lấy mã mời bạn bè cùng vào tranh tài.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-400">
            Đang tải các kiểu chơi…
          </div>
        }
      >
        <CreateRoomWizard />
      </Suspense>
    </main>
  );
}
