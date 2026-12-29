import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RoomLobbyView } from '@/features/rooms/room-lobby-view';

export const metadata: Metadata = {
  title: 'Sảnh phòng thi đấu — ThanhGaming Arena',
};

export default async function RoomDetailPage({
  params,
}: {
  readonly params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Suspense
        fallback={
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-sm text-slate-300">
            Đang vào sảnh phòng...
          </div>
        }
      >
        <RoomLobbyView roomId={roomId} />
      </Suspense>
    </main>
  );
}
