'use client';

import type {
  PlayerIdentity,
  PlayMode,
  PublicRoomListItem,
  RoomSummary,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  Gamepad2,
  Globe,
  Loader2,
  Lock,
  PlusCircle,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  closeRoom,
  fetchMe,
  fetchMyActiveRoom,
  fetchPublicRooms,
} from '@/lib/api-client';
import { PLAY_MODE_LABELS, ROOM_STATUS_LABELS } from '@/lib/labels';
import { subscribeAuthChanges } from '@/lib/supabase-auth';

const FILTER_TABS: readonly { readonly key: 'all' | PlayMode; readonly label: string }[] = [
  { key: 'all', label: 'Tất cả phòng' },
  { key: 'head_to_head', label: 'Đối kháng & Party' },
  { key: 'elimination', label: 'Vượt ải' },
  { key: 'score_attack', label: 'Đua điểm' },
];

export function PublicRoomsBrowser() {
  const [selectedFilter, setSelectedFilter] = useState<'all' | PlayMode>('all');
  const [rooms, setRooms] = useState<readonly PublicRoomListItem[]>([]);
  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);
  const [myActiveRoom, setMyActiveRoom] = useState<RoomSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [confirmCancelRoomId, setConfirmCancelRoomId] = useState<string | null>(null);
  const [cancellingRoomId, setCancellingRoomId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    readonly kind: 'success' | 'error';
    readonly message: string;
  } | null>(null);

  const queryRooms = useCallback(
    (signal?: AbortSignal) => {
      const mode = selectedFilter === 'all' ? undefined : selectedFilter;
      return fetchPublicRooms(mode, signal);
    },
    [selectedFilter],
  );

  const queryBundle = useCallback(
    async (signal?: AbortSignal) => {
      const [list, me, active] = await Promise.all([
        queryRooms(signal),
        fetchMe(signal).catch(() => null),
        fetchMyActiveRoom(signal),
      ]);
      return { list, me, active };
    },
    [queryRooms],
  );

  useEffect(() => {
    const controller = new AbortController();
    let pollController: AbortController | null = null;
    const applyBundle = (res: {
      readonly list: readonly PublicRoomListItem[];
      readonly me: PlayerIdentity | null;
      readonly active: RoomSummary | null;
    }) => {
      setRooms(res.list);
      setViewer(res.me);
      setMyActiveRoom(res.active);
    };

    void queryBundle(controller.signal)
      .then(applyBundle)
      .catch(() => undefined)
      .finally(() => setIsLoading(false));

    const unsubscribe = subscribeAuthChanges(() => {
      void queryBundle()
        .then(applyBundle)
        .catch(() => undefined);
    });

    const interval = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        pollController?.abort();
        pollController = new AbortController();
        void queryBundle(pollController.signal)
          .then(applyBundle)
          .catch(() => undefined);
      }
    }, 15_000);

    return () => {
      controller.abort();
      pollController?.abort();
      unsubscribe();
      clearInterval(interval);
    };
  }, [queryBundle]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    const controller = new AbortController();
    void queryBundle(controller.signal)
      .then((res) => {
        setRooms(res.list);
        setViewer(res.me);
        setMyActiveRoom(res.active);
      })
      .catch(() => undefined)
      .finally(() => setIsRefreshing(false));
  };

  const handleCancelRoom = async (roomId: string) => {
    setBanner(null);
    setCancellingRoomId(roomId);
    try {
      await closeRoom(roomId, 'Chủ phòng hủy từ sảnh công khai');
      setRooms((prev) => prev.filter((r) => r.id !== roomId));
      setMyActiveRoom((prev) => (prev?.id === roomId ? null : prev));
      setConfirmCancelRoomId(null);
      setBanner({
        kind: 'success',
        message: 'Đã hủy phòng cũ thành công — bạn có thể mở phòng mới ngay bây giờ!',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Chưa hủy được phòng lúc này.',
      });
    } finally {
      setCancellingRoomId(null);
    }
  };

  return (
    <section className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/70 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30">
            <Globe className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-lg font-extrabold text-white sm:text-xl">
              Sảnh Phòng Công Khai Đang Mở
            </h2>
            <p className="text-xs text-slate-400">
              Bấm vào phòng bất kỳ để tham gia ngay 1 chạm không cần gõ mã phòng.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleManualRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            banner.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {banner.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          )}
          <span>{banner.message}</span>
        </div>
      )}

      {/* Phòng hiện tại mà bạn đang làm Chủ phòng (hiện cả phòng kín / ẩn) */}
      {myActiveRoom && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/45 bg-amber-500/10 p-4">
          <div className="space-y-1">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
              Phòng bạn đang làm Chủ phòng (tối đa 1 phòng cùng lúc)
            </p>
            <p className="text-sm font-extrabold text-white">
              {myActiveRoom.name}{' '}
              <span className="font-mono text-xs font-bold text-amber-200">
                (Mã: {myActiveRoom.roomCode})
              </span>
            </p>
            <p className="text-xs text-slate-300">
              {ROOM_STATUS_LABELS[myActiveRoom.status]} · {myActiveRoom.activePlayers}/
              {myActiveRoom.maxPlayers} ghế
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/rooms/${myActiveRoom.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-indigo-400"
            >
              Vào lại phòng
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>

            {confirmCancelRoomId === myActiveRoom.id ? (
              <>
                <button
                  type="button"
                  disabled={cancellingRoomId === myActiveRoom.id}
                  onClick={() => void handleCancelRoom(myActiveRoom.id)}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-extrabold text-white transition hover:bg-rose-500 disabled:opacity-50"
                >
                  {cancellingRoomId === myActiveRoom.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Xác nhận hủy?
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCancelRoomId(null)}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                >
                  Giữ lại
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmCancelRoomId(myActiveRoom.id)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hủy phòng
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {FILTER_TABS.map((tab) => {
          const active = selectedFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                if (tab.key !== selectedFilter) {
                  setIsLoading(true);
                  setSelectedFilter(tab.key);
                }
              }}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? 'border-indigo-400 bg-indigo-500/20 text-white'
                  : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-950/60 p-6 text-xs text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
          Đang tìm các bàn chơi đang mở...
        </div>
      ) : rooms.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-800 bg-slate-950/50 p-6">
          <p className="text-xs text-slate-400">
            Hiện chưa có phòng công khai nào đang mở ở mục này — bạn hãy là người đầu tiên mở bàn
            nhé!
          </p>
          <Link
            href="/rooms/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-400"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Mở phòng đầu tiên
          </Link>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((room) => {
            const hasOpenSeat = room.status === 'waiting' && room.activePlayers < room.maxPlayers;
            const isMine = Boolean(viewer && room.ownerPlayerId === viewer.id);
            const isConfirming = confirmCancelRoomId === room.id;
            const isCancelling = cancellingRoomId === room.id;
            return (
              <div
                key={room.id}
                className={`flex flex-col justify-between gap-3 rounded-2xl border bg-slate-950/75 p-4 transition ${
                  isMine
                    ? 'border-amber-400/50 hover:border-amber-400/80'
                    : 'border-slate-800 hover:border-indigo-500/40'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-bold text-indigo-200">
                      {room.gameName ?? PLAY_MODE_LABELS[room.playMode]}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isMine && (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                          Phòng của bạn
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          room.status === 'waiting'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {room.status === 'waiting' ? 'Đang chờ người' : 'Đang thi đấu'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <h3 className="truncate text-sm font-extrabold text-white">{room.name}</h3>
                    {room.hasPassword && (
                      <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-label="Có khóa" />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <span>Chủ phòng: {room.hostDisplayName}</span>
                    <span className="inline-flex items-center gap-1 font-bold text-slate-200">
                      <Users className="h-3.5 w-3.5 text-indigo-400" />
                      {room.activePlayers}/{room.maxPlayers} ghế
                    </span>
                  </div>

                  {room.playerNames.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-semibold text-slate-400">Đang trong phòng:</span>
                      {room.playerNames.map((name, i) => (
                        <span
                          key={`${room.id}-p-${i}`}
                          className="rounded-md border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 font-semibold text-slate-200"
                        >
                          {name}
                        </span>
                      ))}
                      {room.activePlayers > room.playerNames.length && (
                        <span className="text-slate-400">
                          +{room.activePlayers - room.playerNames.length}
                        </span>
                      )}
                    </div>
                  )}

                  {(room.allowSpectators || room.spectatorCount > 0) && (
                    <div className="flex flex-wrap items-center gap-1 text-[11px] text-indigo-200/90">
                      <Eye className="h-3 w-3 shrink-0 text-indigo-400" />
                      {room.spectatorCount > 0 ? (
                        <span>
                          <strong>{room.spectatorCount} khán giả:</strong>{' '}
                          {room.spectatorNames.join(', ')}
                          {room.spectatorCount > room.spectatorNames.length
                            ? ` +${room.spectatorCount - room.spectatorNames.length}`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-slate-500">0 khán giả</span>
                      )}
                    </div>
                  )}
                </div>

                {isMine ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/rooms/${room.id}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-extrabold text-white transition hover:bg-indigo-400"
                    >
                      Vào lại phòng
                    </Link>
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={isCancelling}
                          onClick={() => void handleCancelRoom(room.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-2.5 py-2 text-xs font-extrabold text-white transition hover:bg-rose-500 disabled:opacity-50"
                        >
                          {isCancelling ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            'Xác nhận'
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancelRoomId(null)}
                          className="rounded-xl border border-slate-700 bg-slate-800 px-2 py-2 text-xs font-semibold text-slate-200"
                        >
                          Hủy
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Hủy phòng ${room.name}`}
                        onClick={() => setConfirmCancelRoomId(room.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hủy
                      </button>
                    )}
                  </div>
                ) : (
                  <Link
                    href={`/rooms/${room.id}`}
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                      hasOpenSeat
                        ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                        : 'border border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
                    }`}
                  >
                    {hasOpenSeat ? (
                      <>
                        <Gamepad2 className="h-3.5 w-3.5" />
                        Vào ghế chơi ngay
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        Vào xem trực tiếp
                      </>
                    )}
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
