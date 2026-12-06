import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CreateRoomWizard } from '@/features/rooms/create-room-wizard';

export const metadata: Metadata = {
  title: 'Tạo phòng Mode-first — ThanhGaming Arena',
};

export default function NewRoomPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Tạo phòng thi đấu mới (Mode-first)
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Thực hiện tuần tự: Chọn loại hình chơi → Lọc game tương thích → Cấu hình format → Thông
          tin phòng.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-400">
            Đang khởi tạo trình tạo phòng...
          </div>
        }
      >
        <CreateRoomWizard />
      </Suspense>
    </main>
  );
}
