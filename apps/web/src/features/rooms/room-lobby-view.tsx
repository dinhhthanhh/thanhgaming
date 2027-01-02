'use client';

import type {
  AssignableRoomRole,
  PlayerIdentity,
  RoomMemberLeftEvent,
  RoomMemberPublic,
  RoomPresenceEvent,
  RoomSeatRequestsUpdatedEvent,
  RoomSnapshot,
  SeatChangeRequestKind,
  SeatChangeRequestPublic,
  SocketAck,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  ArrowLeftRight,
  Ban,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  DoorOpen,
  Eye,
  Gamepad2,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  PowerOff,
  RefreshCw,
  Shield,
  Trophy,
  UserMinus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { QuickReactionsBar } from '@/features/rooms/quick-reactions-bar';
import { TournamentArena } from '@/features/tournament/tournament-arena';
import {
  ApiClientError,
  addRoomBot,
  banRoomMember,
  cancelRoomSeatRequest,
  closeRoom,
  createRoomSeatRequest,
  fetchMe,
  fetchRoomSnapshot,
  joinRoom,
  kickRoomMember,
  leaveRoom,
  removeRoomBot,
  respondRoomSeatRequest,
  setRoomReadyHttp,
  switchRoomSeat,
  updateRoomMemberRole,
} from '@/lib/api-client';
import {
  PLAY_MODE_LABELS,
  ROOM_ROLE_LABELS,
  ROOM_STATUS_LABELS,
  ROOM_VISIBILITY_LABELS,
} from '@/lib/labels';
import { recordServerNow } from '@/lib/server-clock';
import { createAuthenticatedRoomSocket } from '@/lib/socket-client';

interface RoomLobbyViewProps {
  readonly roomId: string;
}

const ASSIGNABLE_ROLES: readonly AssignableRoomRole[] = [
  'co_host',
  'referee',
  'player',
  'spectator',
];

function applyMemberUpdateToSnapshot(
  prev: RoomSnapshot | null,
  member: RoomMemberPublic,
  viewerId: string | null,
): RoomSnapshot | null {
  if (!prev) return prev;
  const exists = prev.members.some((m) => m.playerId === member.playerId);
  const nextMembers = exists
    ? prev.members.map((m) => (m.playerId === member.playerId ? member : m))
    : [...prev.members, member];
  const activeCount = nextMembers.filter(
    (m) => m.status === 'active' && m.role !== 'spectator' && m.role !== 'referee',
  ).length;
  const nextViewerRole = member.playerId === viewerId ? member.role : prev.room.viewerRole;
  return {
    ...prev,
    members: nextMembers,
    room: {
      ...prev.room,
      activePlayers: activeCount,
      viewerRole: nextViewerRole,
    },
  };
}

function removeMemberFromSnapshot(
  prev: RoomSnapshot | null,
  playerId: string,
): RoomSnapshot | null {
  if (!prev) return prev;
  const nextMembers = prev.members.filter((m) => m.playerId !== playerId);
  const activeCount = nextMembers.filter(
    (m) => m.status === 'active' && m.role !== 'spectator' && m.role !== 'referee',
  ).length;
  return {
    ...prev,
    members: nextMembers,
    onlinePlayerIds: prev.onlinePlayerIds.filter((id) => id !== playerId),
    room: { ...prev.room, activePlayers: activeCount },
  };
}

async function queryLobbyBundle(
  roomId: string,
  signal?: AbortSignal,
): Promise<{ readonly snapshot: RoomSnapshot; readonly me: PlayerIdentity | null }> {
  const [snapshot, me] = await Promise.all([fetchRoomSnapshot(roomId, signal), fetchMe(signal)]);
  return { snapshot, me };
}

export function RoomLobbyView({ roomId }: RoomLobbyViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const autoSpectatorParam = searchParams.get('autoSpectator') === '1';

  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);
  const [socketState, setSocketState] = useState<'idle' | 'connected' | 'reconnecting'>('idle');
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [activeSocket, setActiveSocket] = useState<Socket | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const joinNoticeTimerRef = useRef<number | null>(null);
  const seenMemberIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      if (joinNoticeTimerRef.current !== null) {
        window.clearTimeout(joinNoticeTimerRef.current);
        joinNoticeTimerRef.current = null;
      }
    };
  }, []);

  const [joinNotice, setJoinNotice] = useState<string | null>(null);
  const [showHeaderSpectators, setShowHeaderSpectators] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [copiedTarget, setCopiedTarget] = useState<'code' | 'playLink' | 'watchLink' | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [isTogglingReady, setIsTogglingReady] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [isClosingRoom, setIsClosingRoom] = useState(false);

  // Quick join / watch directly from room page & seat switching
  const [quickJoinName, setQuickJoinName] = useState('');
  const [quickJoinPassword, setQuickJoinPassword] = useState('');
  const [isQuickJoining, setIsQuickJoining] = useState<'play' | 'watch' | null>(null);
  const [isSwitchingSeat, setIsSwitchingSeat] = useState(false);
  const [isAddingBot, setIsAddingBot] = useState(false);
  const [busySeatReqId, setBusySeatReqId] = useState<string | null>(null);
  const [busyTargetPlayerId, setBusyTargetPlayerId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    readonly kind: 'success' | 'error';
    readonly message: string;
  } | null>(() =>
    autoSpectatorParam
      ? {
          kind: 'success',
          message:
            'Bàn đã đủ ghế chơi (hoặc đang đấu dở) — bạn đã tự động lên ghế Khán giả! Bạn có thể bấm Xin đổi chỗ với người đang ngồi ghế.',
        }
      : null,
  );

  const syncFromServer = useCallback(
    async (signal?: AbortSignal) => {
      const bundle = await queryLobbyBundle(roomId, signal);
      setLoadError(null);
      setSnapshot(bundle.snapshot);
      setViewer(bundle.me);
    },
    [roomId],
  );

  const inFlightSnapshotRef = useRef<Promise<void> | null>(null);
  const refreshSnapshotOnly = useCallback((): Promise<void> => {
    if (inFlightSnapshotRef.current) {
      return inFlightSnapshotRef.current;
    }
    const task = fetchRoomSnapshot(roomId)
      .then((next) => {
        setLoadError(null);
        recordServerNow(next.serverNow);
        setSnapshot(next);
      })
      .catch((err: unknown) => {
        if (
          err instanceof ApiClientError &&
          (err.status === 404 || err.code === 'ROOM_NOT_FOUND')
        ) {
          socketRef.current?.disconnect();
          socketRef.current = null;
          setActiveSocket(null);
          setSnapshot(null);
          setLoadError('Phòng chơi này đã được Chủ phòng đóng.');
          return;
        }
        throw err;
      })
      .finally(() => {
        inFlightSnapshotRef.current = null;
      });
    inFlightSnapshotRef.current = task;
    return task;
  }, [roomId]);

  // Initial HTTP snapshot load
  useEffect(() => {
    const controller = new AbortController();
    void queryLobbyBundle(roomId, controller.signal)
      .then((bundle) => {
        setLoadError(null);
        setSnapshot(bundle.snapshot);
        setViewer(bundle.me);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : 'Chưa thể tải sảnh phòng lúc này, bạn thử lại nhé.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [roomId]);

  useEffect(() => {
    if (!snapshot) return;
    seenMemberIdsRef.current = new Set(snapshot.members.map((m) => m.playerId));
  }, [snapshot]);

  // Live Socket.IO subscription & automatic reconnect snapshot recovery
  const viewerId = viewer?.id ?? null;
  const canConnectSocket = Boolean(
    viewerId &&
    snapshot?.room.viewerRole !== null &&
    snapshot?.room.status !== 'cancelled' &&
    snapshot?.room.status !== 'expired',
  );

  useEffect(() => {
    if (!viewerId || !canConnectSocket) {
      return;
    }

    const socket = createAuthenticatedRoomSocket();
    socketRef.current = socket;

    const subscribeToRoom = () => {
      socket.emit('room:subscribe', { roomId }, (ack?: SocketAck<RoomSnapshot>) => {
        if (ack?.ok) {
          recordServerNow(ack.data.serverNow);
          setSnapshot(ack.data);
          setSocketState('connected');
          setActiveSocket(socket);
          setReconnectNonce((n) => n + 1);
          return;
        }
        setSocketState('reconnecting');
        if (
          ack?.error.code === 'ROLE_FORBIDDEN' ||
          ack?.error.code === 'ROOM_NOT_FOUND' ||
          ack?.error.code === 'ROOM_CLOSED'
        ) {
          socket.disconnect();
          setActiveSocket(null);
          setLoadError(
            ack.error.code === 'ROOM_NOT_FOUND' || ack.error.code === 'ROOM_CLOSED'
              ? 'Phòng chơi này đã được Chủ phòng đóng.'
              : ack.error.message,
          );
          setSnapshot(null);
        }
      });
    };

    socket.on('connect', () => {
      setSocketState('connected');
      subscribeToRoom();
    });

    socket.on('disconnect', () => {
      setSocketState('reconnecting');
    });

    socket.on('connect_error', () => {
      setSocketState('reconnecting');
    });

    socket.on('room:snapshot', (incoming: RoomSnapshot) => {
      if (incoming.room.id === roomId) {
        recordServerNow(incoming.serverNow);
        setSnapshot(incoming);
      }
    });

    socket.on('room:member:joined', (member: RoomMemberPublic) => {
      const isNewcomer =
        member.playerId !== viewerId && !seenMemberIdsRef.current.has(member.playerId);
      seenMemberIdsRef.current.add(member.playerId);
      setSnapshot((prev) => applyMemberUpdateToSnapshot(prev, member, viewerId));
      if (isNewcomer) {
        const msg =
          member.role === 'spectator'
            ? `${member.displayName} vừa vào phòng (Khán giả)`
            : `${member.displayName} vừa vào ghế chơi!`;
        setJoinNotice(msg);
        if (joinNoticeTimerRef.current !== null) {
          window.clearTimeout(joinNoticeTimerRef.current);
        }
        joinNoticeTimerRef.current = window.setTimeout(() => {
          joinNoticeTimerRef.current = null;
          setJoinNotice(null);
        }, 5_000);
      }
    });

    socket.on('room:member:updated', (member: RoomMemberPublic) => {
      setSnapshot((prev) => applyMemberUpdateToSnapshot(prev, member, viewerId));
    });

    socket.on('room:member:left', (evt: RoomMemberLeftEvent) => {
      if (evt.roomId !== roomId) return;
      if (evt.playerId === viewerId && (evt.reason === 'kicked' || evt.reason === 'banned')) {
        socket.disconnect();
        setLoadError(
          evt.reason === 'banned'
            ? 'Bạn đã bị Chủ phòng chặn khỏi phòng chơi này.'
            : 'Chủ phòng đã mời bạn rời khỏi sảnh chờ.',
        );
        setSnapshot(null);
        return;
      }

      setSnapshot((prev) => removeMemberFromSnapshot(prev, evt.playerId));
    });

    socket.on('room:presence', (evt: RoomPresenceEvent) => {
      if (evt.roomId !== roomId) return;
      setSnapshot((prev) => {
        if (!prev) return prev;
        const alreadyOnline = prev.onlinePlayerIds.includes(evt.playerId);
        if (evt.onlineStatus === 'online') {
          return alreadyOnline
            ? prev
            : { ...prev, onlinePlayerIds: [...prev.onlinePlayerIds, evt.playerId] };
        }
        return alreadyOnline
          ? { ...prev, onlinePlayerIds: prev.onlinePlayerIds.filter((id) => id !== evt.playerId) }
          : prev;
      });
    });

    socket.on('room:seat_requests:updated', (evt: RoomSeatRequestsUpdatedEvent) => {
      if (evt.roomId !== roomId) return;
      setSnapshot((prev) => (prev ? { ...prev, pendingSeatRequests: evt.requests } : prev));
    });

    socket.on('tournament:updated', () => {
      void refreshSnapshotOnly().catch(() => undefined);
    });

    socket.connect();

    const heartbeatTimer = setInterval(() => {
      if (socket.connected && (typeof document === 'undefined' || !document.hidden)) {
        socket.emit('presence:ping', { clientTime: new Date().toISOString() });
      }
    }, 45_000);

    return () => {
      clearInterval(heartbeatTimer);
      if (socket.connected) {
        socket.emit('room:unsubscribe', { roomId });
      }
      socket.disconnect();
      socketRef.current = null;
      setActiveSocket(null);
    };
  }, [canConnectSocket, refreshSnapshotOnly, roomId, viewerId]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    setFeedback(null);
    void syncFromServer()
      .catch((err: unknown) => {
        setFeedback({
          kind: 'error',
          message: err instanceof ApiClientError ? err.message : 'Làm mới chưa thành công.',
        });
      })
      .finally(() => setIsRefreshing(false));
  };

  const handleCopy = async (kind: 'code' | 'playLink' | 'watchLink', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(kind);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedTarget((curr) => (curr === kind ? null : curr));
      }, 2000);
    } catch {
      setFeedback({ kind: 'error', message: 'Trình duyệt chưa cho phép sao chép tự động.' });
    }
  };

  const handleQuickJoin = async (asSpectator: boolean, roomCode: string) => {
    setFeedback(null);
    const trimmedName = quickJoinName.trim() || viewer?.displayName || undefined;

    setIsQuickJoining(asSpectator ? 'watch' : 'play');
    try {
      const joined = await joinRoom({
        roomCode,
        displayName: trimmedName,
        password: quickJoinPassword || undefined,
        asSpectator,
      });
      await syncFromServer();
      setFeedback({
        kind: 'success',
        message: joined.autoSeatedAsSpectator
          ? 'Bàn đang đấu hoặc đã đủ ghế — bạn đang ngồi xem trực tiếp, hết ván có thể vào ghế chơi ngay!'
          : asSpectator
            ? 'Bạn đang ngồi xem trực tiếp bàn đấu!'
            : 'Bạn đã ngồi vào ghế thi đấu!',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Chưa thể vào phòng lúc này.',
      });
    } finally {
      setIsQuickJoining(null);
    }
  };

  const handleSwitchSeat = async (seat: 'player' | 'spectator') => {
    setFeedback(null);
    setIsSwitchingSeat(true);
    try {
      const updated = await switchRoomSeat(roomId, seat);
      setSnapshot((prev) => applyMemberUpdateToSnapshot(prev, updated, viewerId));
      setFeedback({
        kind: 'success',
        message:
          seat === 'player'
            ? 'Bạn đã ngồi vào ghế thi đấu! Sẵn sàng chiến ván tiếp theo.'
            : 'Bạn đã chuyển ra ngồi xem, nhường ghế cho bạn khác vào chơi.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Chưa đổi được ghế lúc này.',
      });
    } finally {
      setIsSwitchingSeat(false);
    }
  };

  const handleAddBot = async () => {
    setFeedback(null);
    setIsAddingBot(true);
    try {
      const botMember = await addRoomBot(roomId);
      setSnapshot((prev) => applyMemberUpdateToSnapshot(prev, botMember, viewerId));
      setFeedback({
        kind: 'success',
        message: `Đã mời ${botMember.displayName} ngồi vào ghế trống!`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Chưa thêm được Bot AI.',
      });
    } finally {
      setIsAddingBot(false);
    }
  };

  const handleRemoveBot = async (target: RoomMemberPublic) => {
    setFeedback(null);
    setBusyMemberId(target.memberId);
    try {
      await removeRoomBot(roomId, target.playerId);
      setSnapshot((prev) => removeMemberFromSnapshot(prev, target.playerId));
      setFeedback({
        kind: 'success',
        message: `Đã cho ${target.displayName} rời ghế.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Chưa xóa được Bot AI.',
      });
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleToggleReady = async (nextReady: boolean) => {
    setFeedback(null);
    setIsTogglingReady(true);
    try {
      const sock = socketRef.current;
      const updated = sock?.connected
        ? await new Promise<RoomMemberPublic>((resolve, reject) => {
            sock.emit(
              'player:ready:set',
              { roomId, ready: nextReady },
              (ack?: SocketAck<RoomMemberPublic>) => {
                if (ack?.ok) {
                  resolve(ack.data);
                } else {
                  reject(new Error(ack?.error.message ?? 'Không thể đổi trạng thái sẵn sàng.'));
                }
              },
            );
          })
        : await setRoomReadyHttp(roomId, nextReady);
      setSnapshot((prev) => applyMemberUpdateToSnapshot(prev, updated, viewerId));
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Không thể cập nhật trạng thái sẵn sàng.',
      });
    } finally {
      setIsTogglingReady(false);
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
      const updatedRoom = await closeRoom(roomId, closeReason.trim() || undefined);
      setSnapshot((prev) => (prev ? { ...prev, room: updatedRoom } : prev));
      if (updatedRoom.status === 'cancelled') {
        socketRef.current?.disconnect();
        socketRef.current = null;
        setActiveSocket(null);
      }
      setConfirmCloseOpen(false);
      setFeedback({ kind: 'success', message: 'Đã hủy phòng chơi.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Không thể hủy phòng.',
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
      setSnapshot((prev) => applyMemberUpdateToSnapshot(prev, updated, viewerId));
      setFeedback({
        kind: 'success',
        message: `Đã chuyển ${target.displayName} sang vai trò ${ROOM_ROLE_LABELS[newRole]}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Không thể đổi vai trò.',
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
      setSnapshot((prev) => removeMemberFromSnapshot(prev, target.playerId));
      setFeedback({
        kind: 'success',
        message:
          action === 'kick'
            ? `Đã mời ${target.displayName} ra khỏi phòng.`
            : `Đã chặn ${target.displayName} khỏi phòng.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Thao tác chưa thành công.',
      });
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleSendSeatRequest = async (target: RoomMemberPublic, kind: SeatChangeRequestKind) => {
    setFeedback(null);
    setBusyTargetPlayerId(target.playerId);
    try {
      const created = await createRoomSeatRequest(roomId, target.playerId, kind);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              pendingSeatRequests: [
                ...(prev.pendingSeatRequests ?? []).filter((r) => r.id !== created.id),
                created,
              ],
            }
          : prev,
      );
      setFeedback({
        kind: 'success',
        message:
          kind === 'swap_seat'
            ? `Đã gửi yêu cầu đổi chỗ tới ${target.displayName} — đang chờ đồng ý!`
            : `Đã gửi yêu cầu lên ghế khán giả tới ${target.displayName} — đang chờ đồng ý!`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Chưa gửi được yêu cầu đổi ghế.',
      });
    } finally {
      setBusyTargetPlayerId(null);
    }
  };

  const handleRespondSeatRequest = async (
    req: SeatChangeRequestPublic,
    decision: 'accept' | 'decline',
  ) => {
    setFeedback(null);
    setBusySeatReqId(req.id);
    try {
      const res = await respondRoomSeatRequest(roomId, req.id, decision);
      setSnapshot((prev) => {
        if (!prev) return prev;
        let next: RoomSnapshot | null = {
          ...prev,
          pendingSeatRequests: (prev.pendingSeatRequests ?? []).filter((r) => r.id !== req.id),
        };
        for (const m of res.updatedMembers) {
          next = applyMemberUpdateToSnapshot(next, m, viewerId);
        }
        return next;
      });
      setFeedback({
        kind: 'success',
        message:
          decision === 'accept'
            ? req.kind === 'swap_seat'
              ? `Đã đồng ý đổi chỗ với ${req.requesterDisplayName}!`
              : `Bạn đã đồng ý lên ghế khán giả theo yêu cầu của ${req.requesterDisplayName}.`
            : `Đã từ chối yêu cầu của ${req.requesterDisplayName}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Chưa phản hồi được yêu cầu.',
      });
    } finally {
      setBusySeatReqId(null);
    }
  };

  const handleCancelSeatRequest = async (req: SeatChangeRequestPublic) => {
    setFeedback(null);
    setBusySeatReqId(req.id);
    try {
      await cancelRoomSeatRequest(roomId, req.id);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              pendingSeatRequests: (prev.pendingSeatRequests ?? []).filter((r) => r.id !== req.id),
            }
          : prev,
      );
      setFeedback({ kind: 'success', message: 'Đã hủy yêu cầu đổi ghế.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Chưa hủy được yêu cầu.',
      });
    } finally {
      setBusySeatReqId(null);
    }
  };

  const onlineSet = useMemo(
    () => new Set(snapshot?.onlinePlayerIds ?? []),
    [snapshot?.onlinePlayerIds],
  );
  const pendingSeatRequests = useMemo(
    () => snapshot?.pendingSeatRequests ?? [],
    [snapshot?.pendingSeatRequests],
  );
  const incomingSeatRequests = useMemo(
    () => (viewerId ? pendingSeatRequests.filter((r) => r.targetPlayerId === viewerId) : []),
    [pendingSeatRequests, viewerId],
  );
  const outgoingSeatRequests = useMemo(
    () => (viewerId ? pendingSeatRequests.filter((r) => r.requesterPlayerId === viewerId) : []),
    [pendingSeatRequests, viewerId],
  );

  if (isLoading) {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-sm text-slate-300">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
        Đang vào sảnh phòng...
      </div>
    );
  }

  if (loadError || !snapshot) {
    return (
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-8">
        <div className="flex items-start gap-3 text-rose-200">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div>
            <h2 className="text-base font-bold text-white">Chưa thể vào sảnh phòng này</h2>
            <p className="mt-1 text-sm text-slate-300">
              {loadError ?? 'Phòng kín yêu cầu nhập mã phòng để vào.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            href="/join"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
          >
            <KeyRound className="h-4 w-4" />
            Nhập mã vào phòng
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  const { room, members } = snapshot;
  const viewerRole = room.viewerRole;
  const isOwner = Boolean(viewer && room.ownerPlayerId === viewer.id) || viewerRole === 'owner';
  const isRoomOpen =
    room.status === 'waiting' || room.status === 'draft' || room.status === 'running';
  const canLeave = viewerRole !== null && !isOwner && isRoomOpen;

  const selfMember = viewer ? (members.find((m) => m.playerId === viewer.id) ?? null) : null;
  const canToggleReady =
    selfMember !== null &&
    selfMember.role !== 'spectator' &&
    selfMember.role !== 'referee' &&
    room.status === 'waiting';
  const seatedMembers = members.filter((m) => m.role !== 'spectator' && m.role !== 'referee');
  const spectatorMembers = members.filter((m) => m.role === 'spectator' || m.role === 'referee');
  const readyCount = seatedMembers.filter((m) => m.isReady).length;
  const spectatorCount = spectatorMembers.length;
  const openSeats = Math.max(0, room.maxPlayers - room.activePlayers);
  const canJoinAsPlayer = room.status === 'waiting' && openSeats > 0;

  const renderMemberRow = (member: RoomMemberPublic) => {
    const isSelf = viewer?.id === member.playerId;
    const isOnline = member.isBot || onlineSet.has(member.playerId);
    const isRowBusy = busyMemberId === member.memberId;

    const isTargetOwner = member.playerId === room.ownerPlayerId || member.role === 'owner';
    const canEditRole = isOwner && !isSelf && !member.isBot && !isTargetOwner && isRoomOpen;
    const canKickTarget =
      isRoomOpen &&
      !isSelf &&
      !member.isBot &&
      !isTargetOwner &&
      (isOwner || (viewerRole === 'co_host' && member.role !== 'co_host'));
    const canBanTarget = isRoomOpen && !isSelf && !member.isBot && !isTargetOwner && isOwner;
    const canRemoveBot =
      member.isBot && room.status === 'waiting' && (isOwner || viewerRole === 'co_host');

    const selfIsSeated =
      selfMember !== null && selfMember.role !== 'spectator' && selfMember.role !== 'referee';
    const selfIsReferee = selfMember?.role === 'referee';
    const targetIsSeated = member.role !== 'spectator' && member.role !== 'referee';
    const targetIsReferee = member.role === 'referee';
    const canRequestSeat =
      room.status === 'waiting' &&
      room.allowSpectators &&
      selfMember !== null &&
      !isSelf &&
      !member.isBot &&
      !targetIsReferee;
    const hasPendingToTarget = outgoingSeatRequests.some(
      (r) => r.targetPlayerId === member.playerId,
    );
    const showSwapBtn = canRequestSeat && !selfIsReferee && selfIsSeated !== targetIsSeated;
    const showMoveToSpecBtn = canRequestSeat && targetIsSeated;
    const isSeatTargetBusy = busyTargetPlayerId === member.playerId;

    return (
      <div
        key={member.memberId}
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
      >
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-bold text-indigo-200 ring-1 ring-indigo-500/30">
            {member.isBot ? (
              <Bot className="h-5 w-5 text-cyan-300" />
            ) : (
              member.displayName.slice(0, 2).toUpperCase()
            )}
            <span
              title={isOnline ? 'Đang trực tuyến' : 'Chưa kết nối trực tiếp'}
              className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-slate-950 ${
                isOnline ? 'bg-emerald-400' : 'bg-slate-600'
              }`}
            />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-white">{member.displayName}</span>
              {isSelf && (
                <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                  Bạn
                </span>
              )}
              {member.isBot && (
                <span className="inline-flex items-center gap-1 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold text-cyan-300">
                  <Bot className="h-3 w-3" />
                  Bot AI
                </span>
              )}
              {member.role === 'spectator' || member.role === 'referee' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                  <Eye className="h-3 w-3" />
                  {member.role === 'referee' ? 'Trọng tài' : 'Đang xem'}
                </span>
              ) : (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    member.isReady
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {member.isReady ? 'Sẵn sàng' : 'Đang chuẩn bị'}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {ROOM_ROLE_LABELS[member.role]}
              {member.isBot
                ? ' · Máy tự động thông minh'
                : member.isGuest
                  ? ' · Khách chơi nhanh'
                  : ' · Thành viên'}
            </p>
          </div>
        </div>

        {(canEditRole || canKickTarget || canBanTarget || canRemoveBot || canRequestSeat) && (
          <div className="flex flex-wrap items-center gap-2">
            {hasPendingToTarget ? (
              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-200">
                Đang chờ đồng ý...
              </span>
            ) : (
              <>
                {showSwapBtn && (
                  <button
                    type="button"
                    disabled={isSeatTargetBusy}
                    onClick={() => void handleSendSeatRequest(member, 'swap_seat')}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    {selfIsSeated ? 'Mời đổi chỗ' : 'Xin đổi chỗ'}
                  </button>
                )}
                {showMoveToSpecBtn && (
                  <button
                    type="button"
                    disabled={isSeatTargetBusy}
                    onClick={() => void handleSendSeatRequest(member, 'move_to_spectator')}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {selfIsSeated ? 'Mời lên khán giả' : 'Yêu cầu lên khán giả'}
                  </button>
                )}
              </>
            )}
            {canRemoveBot && (
              <button
                type="button"
                disabled={isRowBusy}
                onClick={() => void handleRemoveBot(member)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                <UserMinus className="h-3.5 w-3.5" />
                Cho Bot nghỉ
              </button>
            )}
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
                    {roleOpt === 'co_host' && member.isGuest ? ' (cần đăng nhập)' : ''}
                  </option>
                ))}
              </select>
            )}

            {canKickTarget && (
              <button
                type="button"
                disabled={isRowBusy}
                onClick={() => void handleModeration(member, 'kick')}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
              >
                <UserMinus className="h-3.5 w-3.5" />
                Mời ra
              </button>
            )}
            {canBanTarget && (
              <button
                type="button"
                disabled={isRowBusy}
                onClick={() => void handleModeration(member, 'ban')}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                <Ban className="h-3.5 w-3.5" />
                Chặn
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4 [overflow-wrap:anywhere]">
      {joinNotice && (
        <div
          role="status"
          className="inline-flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-4 py-1.5 text-xs font-bold text-emerald-200"
        >
          <Users className="h-3.5 w-3.5 text-emerald-300" />
          <span>{joinNotice}</span>
        </div>
      )}

      {feedback && (feedback.kind === 'error' || room.status === 'waiting') && (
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

      {/* Bảng thông tin sảnh phòng */}
      <section className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-[#0d1424] to-indigo-950/40 p-3 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-indigo-400/40 bg-indigo-500/15 px-3 py-0.5 text-xs font-semibold text-indigo-200">
                {(() => {
                  const firstGameKey =
                    snapshot.currentStage?.gameKey ??
                    snapshot.tournament?.stages[0]?.gameKey ??
                    null;
                  if (
                    room.playMode === 'head_to_head' &&
                    (firstGameKey === 'uno' ||
                      firstGameKey === 'exploding-kittens' ||
                      firstGameKey === 'co-ca-ngua' ||
                      firstGameKey === 'draw-and-guess')
                  ) {
                    return 'Chơi theo nhóm';
                  }
                  return PLAY_MODE_LABELS[room.playMode];
                })()}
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
              {canConnectSocket && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                    socketState === 'connected'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                  }`}
                >
                  {socketState === 'connected' ? (
                    <>
                      <Wifi className="h-3 w-3" />
                      Trực tiếp
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3 w-3" />
                      Đang kết nối lại...
                    </>
                  )}
                </span>
              )}
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              {room.name}
            </h1>

            {room.description && (
              <p className="max-w-2xl text-sm leading-relaxed text-slate-300">{room.description}</p>
            )}
          </div>

          {/* Mã mời bạn bè & Khán giả */}
          <div className="rounded-2xl border border-slate-700/80 bg-slate-950/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Mời người chơi &amp; Khán giả vào xem
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="font-mono text-2xl font-extrabold tracking-widest text-emerald-300">
                {room.roomCode}
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('code', room.roomCode)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                {copiedTarget === 'code' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Đã chép mã
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Chép mã
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    'playLink',
                    `${window.location.origin}/join?code=${room.roomCode}`,
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
              >
                {copiedTarget === 'playLink' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Đã chép link đấu
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5" />
                    Link mời đấu
                  </>
                )}
              </button>
              {room.allowSpectators && (
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'watchLink',
                      `${window.location.origin}/join?code=${room.roomCode}&watch=1`,
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
                >
                  {copiedTarget === 'watchLink' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Đã chép link xem
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      Link mời xem
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Thanh công cụ người chơi */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 pt-5">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-bold text-white">
              <Users className="h-4 w-4 text-indigo-400" />
              Ghế chơi: {room.activePlayers} / {room.maxPlayers}
            </span>
            <span className="font-semibold text-emerald-300">Sẵn sàng: {readyCount} người</span>
            {room.allowSpectators && (
              <span className="inline-flex items-center gap-1 text-indigo-200">
                <Eye className="h-3.5 w-3.5 text-indigo-400" />
                Khán giả: {spectatorCount}
              </span>
            )}
            {viewerRole && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 font-semibold text-indigo-200">
                <Shield className="h-3.5 w-3.5" />
                {ROOM_ROLE_LABELS[viewerRole]}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {(isOwner || viewerRole === 'co_host') &&
              room.playMode === 'head_to_head' &&
              room.status === 'waiting' &&
              openSeats > 0 && (
                <button
                  type="button"
                  disabled={isAddingBot}
                  onClick={() => void handleAddBot()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-extrabold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
                >
                  {isAddingBot ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Bot className="h-3.5 w-3.5 text-cyan-300" />
                  )}
                  + Thêm Bot AI ({openSeats} ghế trống)
                </button>
              )}

            {selfMember &&
              selfMember.role === 'spectator' &&
              room.status === 'waiting' &&
              openSeats > 0 && (
                <button
                  type="button"
                  disabled={isSwitchingSeat}
                  onClick={() => void handleSwitchSeat('player')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isSwitchingSeat ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Gamepad2 className="h-3.5 w-3.5" />
                  )}
                  Xuống ghế chơi (còn {openSeats} chỗ!)
                </button>
              )}

            {selfMember &&
              selfMember.role !== 'spectator' &&
              room.status === 'waiting' &&
              room.allowSpectators && (
                <button
                  type="button"
                  disabled={isSwitchingSeat}
                  onClick={() => void handleSwitchSeat('spectator')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
                >
                  {isSwitchingSeat ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  Lên ghế khán giả
                </button>
              )}

            {canToggleReady && selfMember && (
              <button
                type="button"
                disabled={isTogglingReady}
                onClick={() => void handleToggleReady(!selfMember.isReady)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold shadow-sm transition disabled:opacity-50 ${
                  selfMember.isReady
                    ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                    : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                }`}
              >
                {isTogglingReady ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {selfMember.isReady ? 'Hủy sẵn sàng' : 'Báo sẵn sàng'}
              </button>
            )}

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              Tải lại
            </button>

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
                Hủy phòng
              </button>
            )}
          </div>
        </div>

        {/* Thanh tên người chơi & khán giả nhanh (luôn hiện cả khi đang đấu) */}
        {members.length > 0 && (
          <div className="mt-4 space-y-2 rounded-2xl border border-slate-800/80 bg-slate-950/60 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 font-bold text-slate-400">Trên bàn:</span>
              {seatedMembers.map((m) => {
                const isOnline = m.isBot || onlineSet.has(m.playerId);
                return (
                  <span
                    key={m.memberId}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900 px-2.5 py-0.5 font-semibold text-slate-100"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                      }`}
                    />
                    {m.isBot && <Bot className="h-3 w-3 text-cyan-300" />}
                    <span>{m.displayName}</span>
                    {viewer?.id === m.playerId && (
                      <span className="text-[10px] text-indigo-300">(Bạn)</span>
                    )}
                    {room.status === 'waiting' && m.isReady && (
                      <CheckCircle2
                        aria-label="Đã sẵn sàng"
                        className="size-3.5 text-emerald-300"
                      />
                    )}
                  </span>
                );
              })}
            </div>

            {(room.allowSpectators || spectatorCount > 0) && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowHeaderSpectators((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-0.5 font-semibold text-indigo-200 transition hover:bg-indigo-500/20"
                >
                  <Eye className="h-3 w-3 text-indigo-300" />
                  Xem danh sách khán giả ({spectatorCount})
                </button>
                <a
                  href="#room-spectators-panel"
                  className="text-[11px] font-medium text-slate-400 underline-offset-2 hover:text-indigo-200 hover:underline"
                >
                  Mở bảng chi tiết ↓
                </a>
                {(showHeaderSpectators || (spectatorCount > 0 && spectatorCount <= 6)) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {spectatorMembers.length === 0 ? (
                      <span className="text-[11px] text-slate-500">Chưa có khán giả nào.</span>
                    ) : (
                      spectatorMembers.map((m) => (
                        <span
                          key={m.memberId}
                          className="inline-flex items-center gap-1 rounded-full border border-indigo-500/25 bg-slate-900/90 px-2 py-0.5 text-[11px] font-medium text-indigo-100"
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              onlineSet.has(m.playerId) ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                          {m.displayName}
                          {viewer?.id === m.playerId ? ' (Bạn)' : ''}
                        </span>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {confirmCloseOpen && isOwner && isRoomOpen && (
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4">
            <div className="min-w-[240px] flex-1">
              <label
                htmlFor="close-room-reason"
                className="block text-xs font-semibold text-rose-200"
              >
                Bạn chắc chắn muốn hủy phòng chơi này? Mọi người sẽ thấy phòng đã đóng.
              </label>
              <input
                id="close-room-reason"
                type="text"
                maxLength={500}
                placeholder="Ghi chú lý do hủy phòng (không bắt buộc)"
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
                Giữ lại
              </button>
              <button
                type="button"
                disabled={isClosingRoom}
                onClick={() => void handleCloseRoom()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {isClosingRoom && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Xác nhận hủy phòng
              </button>
            </div>
          </div>
        )}

        {room.status === 'cancelled' && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-100">
            <span>Phòng này đã được hủy. Bạn có thể mở phòng mới hoặc quay lại sảnh chính.</span>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/rooms/new"
                className="rounded-xl bg-emerald-500 px-3.5 py-2 font-extrabold text-slate-950 transition hover:bg-emerald-400"
              >
                Mở phòng mới
              </Link>
              <Link
                href="/"
                className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 font-semibold text-slate-200 hover:bg-slate-700"
              >
                Về trang chủ
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Yêu cầu đổi ghế / lên khán giả đang chờ BẠN đồng ý */}
      {room.status === 'waiting' && incomingSeatRequests.length > 0 && (
        <section className="space-y-2.5 rounded-2xl border border-amber-400/50 bg-amber-500/10 p-4">
          <p className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-200">
            <ArrowLeftRight className="h-4 w-4 text-amber-300" />
            Có yêu cầu đổi ghế chờ bạn đồng ý ({incomingSeatRequests.length})
          </p>
          <div className="space-y-2">
            {incomingSeatRequests.map((req) => {
              const busy = busySeatReqId === req.id;
              return (
                <div
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-slate-950/70 px-3.5 py-2.5 text-xs"
                >
                  <span className="text-slate-100">
                    <strong className="text-amber-300">{req.requesterDisplayName}</strong>{' '}
                    {req.kind === 'swap_seat'
                      ? 'muốn đổi chỗ ghế chơi ↔ ghế khán giả với bạn!'
                      : 'nhờ bạn nhường ghế và lên ghế khán giả nhé!'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRespondSeatRequest(req, 'accept')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 font-extrabold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      Đồng ý
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRespondSeatRequest(req, 'decline')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Từ chối
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Yêu cầu đổi ghế BẠN đã gửi đi */}
      {room.status === 'waiting' && outgoingSeatRequests.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-2.5 text-xs text-slate-300">
          <span className="font-semibold text-slate-400">Đang chờ đồng ý:</span>
          {outgoingSeatRequests.map((req) => (
            <span
              key={req.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/15 px-2.5 py-1 text-indigo-100"
            >
              <span>
                {req.kind === 'swap_seat' ? 'Đổi chỗ' : 'Mời lên khán giả'} →{' '}
                <strong>{req.targetDisplayName}</strong>
              </span>
              <button
                type="button"
                disabled={busySeatReqId === req.id}
                onClick={() => void handleCancelSeatRequest(req)}
                className="rounded px-1 text-[11px] font-bold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
              >
                Hủy
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Thông báo thân thiện khi đang ngồi xem chờ ván tiếp theo */}
      {selfMember?.role === 'spectator' && room.playMode === 'head_to_head' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/35 bg-indigo-500/10 px-5 py-3.5 text-xs text-indigo-100">
          <div className="flex items-center gap-2.5">
            <Eye className="h-4 w-4 shrink-0 text-indigo-300" />
            <span>
              {room.status === 'running'
                ? 'Bàn đang đấu dở — bạn đang ngồi xem trực tiếp! Xem xong ván này là bấm vào ghế chơi được ngay.'
                : openSeats > 0
                  ? `Đang còn ${openSeats} ghế trống trên bàn — bấm "Ngồi vào ghế chơi" nếu bạn muốn tham gia ván tiếp theo!`
                  : 'Ghế trên bàn hiện đã đủ người — bạn đang ngồi xem trực tiếp, khi có bạn nhường ghế sẽ vào chơi ngay!'}
            </span>
          </div>
          {room.status === 'waiting' && openSeats > 0 && (
            <button
              type="button"
              disabled={isSwitchingSeat}
              onClick={() => void handleSwitchSeat('player')}
              className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              Vào ghế chơi ngay
            </button>
          )}
        </div>
      )}

      {/* Khung vào nhanh cho người mới mở link phòng (Vào thi đấu hoặc Vào xem trực tiếp) */}
      {viewerRole === null && isRoomOpen && (canJoinAsPlayer || room.allowSpectators) && (
        <section className="rounded-2xl border border-indigo-400/40 bg-indigo-500/10 p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2 min-w-[240px] flex-1">
              <h2 className="text-sm font-extrabold text-white">
                {canJoinAsPlayer
                  ? 'Vào bàn chơi ngay (không cần đăng ký tài khoản!)'
                  : 'Bàn đấu đang diễn ra hoặc đã đủ ghế — Vào ngồi xem chờ ván sau!'}
              </h2>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {!viewer && (
                  <input
                    type="text"
                    maxLength={32}
                    placeholder="Tên của bạn (để trống tự lấy User ngẫu nhiên)"
                    value={quickJoinName}
                    onChange={(e) => setQuickJoinName(e.target.value)}
                    className="min-w-[210px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-indigo-400"
                  />
                )}
                {room.hasPassword && (
                  <input
                    type="password"
                    maxLength={128}
                    placeholder="Mật khẩu phòng"
                    value={quickJoinPassword}
                    onChange={(e) => setQuickJoinPassword(e.target.value)}
                    className="min-w-[160px] rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-indigo-400"
                  />
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canJoinAsPlayer && (
                <button
                  type="button"
                  disabled={isQuickJoining !== null}
                  onClick={() => void handleQuickJoin(false, room.roomCode)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isQuickJoining === 'play' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Gamepad2 className="h-3.5 w-3.5" />
                  )}
                  Vào thi đấu
                </button>
              )}

              {room.allowSpectators && (
                <button
                  type="button"
                  disabled={isQuickJoining !== null}
                  onClick={() => void handleQuickJoin(true, room.roomCode)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-indigo-400 disabled:opacity-50"
                >
                  {isQuickJoining === 'watch' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  Vào xem trực tiếp (Khán giả)
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Bảng Tỉ Số Tích Lũy Chuỗi Ván (giữ qua các lần Mở ván mới / Rematch) */}
      {room.seriesScores.length > 0 && (
        <section className="rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-slate-900/80 to-indigo-500/10 px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-300">
              <Trophy className="h-4 w-4 text-amber-400" />
              Bảng tỉ số chuỗi ván của bàn
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {room.seriesScores.map((entry, idx) => (
                <span
                  key={entry.playerId}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold ${
                    idx === 0 && entry.wins > 0
                      ? 'border-amber-400/50 bg-amber-500/20 text-amber-100'
                      : 'border-slate-700/80 bg-slate-950/70 text-slate-200'
                  }`}
                >
                  <span>{entry.displayName}:</span>
                  <strong className="text-emerald-300">{entry.wins} thắng</strong>
                  <span className="text-[10px] text-slate-400">({entry.gamesPlayed} ván)</span>
                </span>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Biểu cảm & câu khịa nhanh realtime */}
      {canConnectSocket && activeSocket && (
        <QuickReactionsBar roomId={room.id} socket={activeSocket} />
      )}

      {socketState === 'reconnecting' && room.status === 'running' && (
        <p
          role="status"
          className="order-first flex items-center gap-2 rounded-xl bg-amber-400/10 px-3 py-2 text-sm text-amber-200"
        >
          <Loader2 className="size-4 shrink-0 animate-spin" /> Đang kết nối lại và đồng bộ ván chơi…
        </p>
      )}
      {/* Khu vực Thi đấu & Trò chơi trực tiếp */}
      <TournamentArena
        snapshot={snapshot}
        viewer={viewer}
        socket={activeSocket}
        reconnectNonce={reconnectNonce}
        onSnapshotRefresh={refreshSnapshotOnly}
      />

      {/* Danh sách người chơi trên bàn & Danh sách khán giả tách riêng */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">
                Người chơi trên bàn ({seatedMembers.length}/{room.maxPlayers} ghế)
              </h2>
              <p className="text-xs text-slate-400">
                Danh sách tự động cập nhật ngay khi có bạn mới vào phòng hoặc bấm sẵn sàng.
              </p>
            </div>
          </div>

          {seatedMembers.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">Chưa có người chơi nào ngồi ghế.</p>
          ) : (
            <div className="mt-4 divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/50">
              {seatedMembers.map((member) => renderMemberRow(member))}
            </div>
          )}
        </section>

        {(room.allowSpectators || spectatorMembers.length > 0) && (
          <section
            id="room-spectators-panel"
            className="rounded-2xl border border-indigo-500/25 bg-slate-900/70 p-6 lg:col-span-5"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="inline-flex items-center gap-2 text-lg font-bold text-white">
                  <Eye className="h-4 w-4 text-indigo-400" />
                  Danh sách khán giả ({spectatorMembers.length})
                </h2>
                <p className="text-xs text-slate-400">
                  Khán giả có thể xem trực tiếp và xin đổi chỗ khi bàn còn chờ.
                </p>
              </div>
            </div>

            {spectatorMembers.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-6 text-center text-xs text-slate-400">
                Chưa có khán giả nào đang ngồi xem.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/50">
                {spectatorMembers.map((member) => renderMemberRow(member))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
