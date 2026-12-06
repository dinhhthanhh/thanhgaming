'use client';

import type {
  AssignableRoomRole,
  PlayerIdentity,
  RoomMemberPublic,
  RoomSummary,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  DoorOpen,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  PowerOff,
  RefreshCw,
  Shield,
  UserMinus,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  banRoomMember,
  closeRoom,
  fetchMe,
  fetchRoom,
  fetchRoomMembers,
  kickRoomMember,
  leaveRoom,
  updateRoomMemberRole,
} from '@/lib/api-client';
import {
  MEMBER_STATUS_LABELS,
  PLAY_MODE_LABELS,
  ROOM_ROLE_LABELS,
  ROOM_STATUS_LABELS,
  ROOM_VISIBILITY_LABELS,
} from '@/lib/labels';

interface RoomLobbyViewProps {
  readonly roomId: string;
}

const ASSIGNABLE_ROLES: readonly AssignableRoomRole[] = [
  'co_host',
  'referee',
  'player',
  'spectator',
];

export function RoomLobbyView({ roomId }: RoomLobbyViewProps) {
  const router = useRouter();

  const [room, setRoom] = useState<RoomSummary | null>(null);
  const [members, setMembers] = useState<readonly RoomMemberPublic[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [copiedTarget, setCopiedTarget] = useState<'code' | 'link' | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [isClosingRoom, setIsClosingRoom] = useState(false);

  const [feedback, setFeedback] = useState<{
    readonly kind: 'success' | 'error';
    readonly message: string;
  } | null>(null);

  const loadSnapshot = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [roomData, membersPage, me] = await Promise.all([
          fetchRoom(roomId, signal),
          fetchRoomMembers(roomId, undefined, signal),
          fetchMe(signal),
        ]);
        setLoadError(null);
        setRoom(roomData);
        setMembers(membersPage.items);
        setNextCursor(membersPage.nextCursor);
        setViewer(me);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : 'Không thể tải dữ liệu sảnh phòng. Vui lòng thử lại.',
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [roomId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const [roomData, membersPage, me] = await Promise.all([
          fetchRoom(roomId, controller.signal),
          fetchRoomMembers(roomId, undefined, controller.signal),
          fetchMe(controller.signal),
        ]);
        setLoadError(null);
        setRoom(roomData);
        setMembers(membersPage.items);
        setNextCursor(membersPage.nextCursor);
        setViewer(me);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : 'Không thể tải dữ liệu sảnh phòng. Vui lòng thử lại.',
        );
      } finally {
        setIsLoading(false);
      }
    })();
    return () => {
      controller.abort();
    };
  }, [roomId]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    setFeedback(null);
    void loadSnapshot();
  };

  const handleLoadMore = async () => {
    if (!nextCursor || isLoadingMore) {
      return;
    }
    setIsLoadingMore(true);
    try {
      const nextPage = await fetchRoomMembers(roomId, nextCursor);
      setMembers((prev) => {
        const seen = new Set(prev.map((m) => m.memberId));
        const uniqueIncoming = nextPage.items.filter((m) => !seen.has(m.memberId));
        return [...prev, ...uniqueIncoming];
      });
      setNextCursor(nextPage.nextCursor);
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Không thể tải thêm thành viên.',
      });
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleCopy = async (kind: 'code' | 'link', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(kind);
      setTimeout(() => {
        setCopiedTarget((curr) => (curr === kind ? null : curr));
      }, 2000);
    } catch {
      setFeedback({ kind: 'error', message: 'Trình duyệt không cho phép sao chép tự động.' });
    }
  };

  const handleLeave = async () => {
    setFeedback(null);
    setIsLeaving(true);
    try {
      await leaveRoom(roomId);
      router.push('/');
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Không thể rời phòng lúc này.',
      });
      setIsLeaving(false);
    }
  };

  const handleCloseRoom = async () => {
    setFeedback(null);
    setIsClosingRoom(true);
    try {
      const updated = await closeRoom(roomId, closeReason.trim() || undefined);
      setRoom(updated);
      setConfirmCloseOpen(false);
      setFeedback({ kind: 'success', message: 'Đã đóng phòng thành công.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Không thể đóng phòng.',
      });
    } finally {
      setIsClosingRoom(false);
    }
  };

  const handleRoleChange = async (target: RoomMemberPublic, newRole: AssignableRoomRole) => {
    setFeedback(null);
    setBusyMemberId(target.memberId);
    try {
      const updated = await updateRoomMemberRole(roomId, target.playerId, newRole);
      setMembers((prev) => prev.map((m) => (m.memberId === updated.memberId ? updated : m)));
      await loadSnapshot();
      setFeedback({
        kind: 'success',
        message: `Đã đổi vai trò của ${target.displayName} thành ${ROOM_ROLE_LABELS[newRole]}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Không thể cập nhật vai trò.',
      });
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleModeration = async (target: RoomMemberPublic, action: 'kick' | 'ban') => {
    setFeedback(null);
    setBusyMemberId(target.memberId);
    try {
      if (action === 'kick') {
        await kickRoomMember(roomId, target.playerId);
      } else {
        await banRoomMember(roomId, target.playerId);
      }
      await loadSnapshot();
      setFeedback({
        kind: 'success',
        message:
          action === 'kick'
            ? `Đã mời ${target.displayName} rời phòng.`
            : `Đã cấm ${target.displayName} khỏi phòng.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Thao tác quản trị thất bại.',
      });
    } finally {
      setBusyMemberId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-sm text-slate-300">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
        Đang tải thông tin sảnh phòng...
      </div>
    );
  }

  if (loadError || !room) {
    return (
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-8">
        <div className="flex items-start gap-3 text-rose-200">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div>
            <h2 className="text-base font-semibold text-white">Không thể mở sảnh phòng</h2>
            <p className="mt-1 text-sm text-slate-300">
              {loadError ?? 'Phòng không tồn tại hoặc đang ở chế độ riêng tư.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            href="/join"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            <KeyRound className="h-4 w-4" />
            Nhập mã phòng để tham gia
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  const viewerRole = room.viewerRole;
  const isOwner = viewerRole === 'owner';
  const isRoomOpen =
    room.status === 'waiting' || room.status === 'draft' || room.status === 'running';
  const canLeave = viewerRole !== null && viewerRole !== 'owner' && isRoomOpen;

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-2xl border p-4 text-sm ${
            feedback.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Room Summary Banner */}
      <section className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-[#0d1424] to-indigo-950/30 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-indigo-400/40 bg-indigo-500/15 px-3 py-0.5 text-xs font-semibold text-indigo-200">
                Loại hình: {PLAY_MODE_LABELS[room.playMode]} ({room.playMode})
              </span>
              <span
                className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${
                  !isRoomOpen
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                {ROOM_STATUS_LABELS[room.status]}
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-xs text-slate-300">
                {ROOM_VISIBILITY_LABELS[room.visibility]}
              </span>
              {room.hasPassword && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs text-amber-200">
                  <Lock className="h-3 w-3" />
                  Có mật khẩu
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {room.name}
            </h1>

            {room.description && (
              <p className="max-w-2xl text-sm leading-relaxed text-slate-300">{room.description}</p>
            )}
          </div>

          {/* Room Code Invite Box */}
          <div className="rounded-2xl border border-slate-700/80 bg-slate-950/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Mã phòng tham gia
            </p>
            <div className="mt-1 flex items-center gap-3">
              <span className="font-mono text-2xl font-bold tracking-widest text-emerald-300">
                {room.roomCode}
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('code', room.roomCode)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
              >
                {copiedTarget === 'code' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Đã chép
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Sao chép mã
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleCopy('link', `${window.location.origin}/join?code=${room.roomCode}`)
                }
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25"
              >
                {copiedTarget === 'link' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Đã chép link
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5" />
                    Link mời
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Metrics & Action Toolbar */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 pt-5">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Users className="h-4 w-4 text-indigo-400" />
              Người thi đấu: {room.activePlayers} / {room.maxPlayers}
            </span>
            <span>Guest: {room.allowGuests ? 'Cho phép' : 'Tắt'}</span>
            <span>Spectator: {room.allowSpectators ? 'Cho phép' : 'Tắt'}</span>
            {viewerRole && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 font-semibold text-indigo-200">
                <Shield className="h-3.5 w-3.5" />
                Vai trò của bạn: {ROOM_ROLE_LABELS[viewerRole]}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              Làm mới sảnh
            </button>

            {viewerRole === null && room.status === 'waiting' && (
              <Link
                href={`/join?code=${room.roomCode}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Tham gia vào phòng này
              </Link>
            )}

            {canLeave && (
              <button
                type="button"
                onClick={() => void handleLeave()}
                disabled={isLeaving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-rose-500/40 hover:text-rose-200 disabled:opacity-50"
              >
                {isLeaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <DoorOpen className="h-3.5 w-3.5" />
                )}
                Rời phòng
              </button>
            )}

            {isOwner && isRoomOpen && (
              <button
                type="button"
                onClick={() => setConfirmCloseOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
              >
                <PowerOff className="h-3.5 w-3.5" />
                Đóng phòng
              </button>
            )}
          </div>
        </div>

        {/* Inline Close Room Confirmation */}
        {confirmCloseOpen && isOwner && isRoomOpen && (
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4">
            <div className="min-w-[240px] flex-1">
              <label
                htmlFor="close-room-reason"
                className="block text-xs font-semibold text-rose-200"
              >
                Xác nhận đóng phòng vĩnh viễn (ghi vào nhật ký kiểm toán)
              </label>
              <input
                id="close-room-reason"
                type="text"
                maxLength={500}
                placeholder="Lý do đóng phòng (tùy chọn)"
                value={closeReason}
                onChange={(e) => setCloseReason(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-rose-500/30 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-rose-400"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmCloseOpen(false)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isClosingRoom}
                onClick={() => void handleCloseRoom()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {isClosingRoom && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Xác nhận đóng phòng
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Paginated Members Roster */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Danh sách thành viên trong sảnh ({members.length})
            </h2>
            <p className="text-xs text-slate-400">
              Phân trang con trỏ tối đa 50 người/lượt tải · Đồng bộ Realtime Socket.IO sẽ kích hoạt
              ở Milestone M2.
            </p>
          </div>
        </div>

        {members.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">Chưa có thành viên nào đang hoạt động.</p>
        ) : (
          <div className="mt-4 divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/50">
            {members.map((member) => {
              const isSelf = viewer?.id === member.playerId;
              const isRowBusy = busyMemberId === member.memberId;

              const canEditRole = isOwner && !isSelf && member.role !== 'owner' && isRoomOpen;
              const canKickTarget =
                isRoomOpen &&
                !isSelf &&
                member.role !== 'owner' &&
                (isOwner || (viewerRole === 'co_host' && member.role !== 'co_host'));
              const canBanTarget = isRoomOpen && !isSelf && member.role !== 'owner' && isOwner;

              return (
                <div
                  key={member.memberId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-bold text-indigo-200 ring-1 ring-indigo-500/30">
                      {member.displayName.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">
                          {member.displayName}
                        </span>
                        {isSelf && (
                          <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                            Bạn
                          </span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            member.isGuest
                              ? 'bg-slate-800 text-slate-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {member.isGuest ? 'Guest' : 'Account'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {ROOM_ROLE_LABELS[member.role]} · {MEMBER_STATUS_LABELS[member.status]}
                      </p>
                    </div>
                  </div>

                  {/* Host / Co-host Controls */}
                  {(canEditRole || canKickTarget || canBanTarget) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {canEditRole && (
                        <select
                          aria-label={`Đổi vai trò của ${member.displayName}`}
                          disabled={isRowBusy}
                          value={member.role}
                          onChange={(e) =>
                            void handleRoleChange(member, e.target.value as AssignableRoomRole)
                          }
                          className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-400 disabled:opacity-50"
                        >
                          {ASSIGNABLE_ROLES.map((roleOpt) => (
                            <option
                              key={roleOpt}
                              value={roleOpt}
                              disabled={roleOpt === 'co_host' && member.isGuest}
                            >
                              {ROOM_ROLE_LABELS[roleOpt]}
                              {roleOpt === 'co_host' && member.isGuest ? ' (cần Account)' : ''}
                            </option>
                          ))}
                        </select>
                      )}

                      {canKickTarget && (
                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => void handleModeration(member, 'kick')}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                          Kick
                        </button>
                      )}
                      {canBanTarget && (
                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => void handleModeration(member, 'ban')}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Ban
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {nextCursor && (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => void handleLoadMore()}
              disabled={isLoadingMore}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
            >
              {isLoadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Tải thêm thành viên
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
