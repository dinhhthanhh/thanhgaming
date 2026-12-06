import type { Metadata } from 'next';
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
      <RoomLobbyView roomId={roomId} />
    </main>
  );
}
