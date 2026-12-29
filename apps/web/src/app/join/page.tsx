import type { Metadata } from 'next';
import { Suspense } from 'react';
import { JoinRoomForm } from '@/features/rooms/join-room-form';
import { PublicRoomsBrowser } from '@/features/rooms/public-rooms-browser';

export const metadata: Metadata = {
  title: 'Vào phòng chơi — ThanhGaming',
};

export default function JoinRoomPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-xl space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Nhập mã vào phòng
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Nhập mã phòng bạn bè gửi và đặt biệt danh để vào chơi ngay — hoặc chọn nhanh một bàn
            đang mở ở sảnh công khai bên dưới!
          </p>
        </div>

        <Suspense
          fallback={
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-400">
              Đang mở trang vào phòng...
            </div>
          }
        >
          <JoinRoomForm />
        </Suspense>
      </div>

      <PublicRoomsBrowser />
    </main>
  );
}
