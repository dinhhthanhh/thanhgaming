import { Global, Injectable, Module } from '@nestjs/common';
import type { DrawCanvasCommand, SeatChangeRequestPublic } from '@thanhgaming/contracts';
import type { Server } from 'socket.io';

const MAX_CANVAS_MATCHES = 100;
const MAX_CANVAS_COMMANDS_PER_TURN = 250;
const MAX_SEAT_REQUESTS_PER_ROOM = 30;

export function toRoomChannel(roomId: string): string {
  return `room:${roomId}`;
}

export function toPlayerChannel(playerId: string): string {
  return `player:${playerId}`;
}

@Injectable()
export class RealtimeEventsBus {
  private server: Server | null = null;
  // roomId -> Map<playerId, Set<socketId>>
  private readonly roomSockets = new Map<string, Map<string, Set<string>>>();
  // socketId -> Set<roomId>
  private readonly socketRooms = new Map<string, Set<string>>();
  // Ephemeral RAM-only canvas buffer: matchId -> { turnIndex, commands } (zero disk writes)
  private readonly drawCanvasByMatch = new Map<
    string,
    { turnIndex: number; commands: DrawCanvasCommand[] }
  >();
  // Ephemeral RAM-only consent seat-change requests: roomId -> SeatChangeRequestPublic[]
  private readonly seatRequestsByRoom = new Map<string, SeatChangeRequestPublic[]>();

  bindServer(server: Server): void {
    this.server = server;
  }

  touchPresence(): string {
    return new Date().toISOString();
  }

  hasRoomsForSocket(socketId: string): boolean {
    const rooms = this.socketRooms.get(socketId);
    return Boolean(rooms && rooms.size > 0);
  }

  trackRoomJoin(
    roomId: string,
    playerId: string,
    socketId: string,
  ): {
    readonly becameOnline: boolean;
    readonly lastSeenAt: string;
  } {
    const lastSeenAt = this.touchPresence();
    let playersMap = this.roomSockets.get(roomId);
    if (!playersMap) {
      playersMap = new Map<string, Set<string>>();
      this.roomSockets.set(roomId, playersMap);
    }

    let sockets = playersMap.get(playerId);
    const wasOffline = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Set<string>();
      playersMap.set(playerId, sockets);
    }
    sockets.add(socketId);

    let joinedRooms = this.socketRooms.get(socketId);
    if (!joinedRooms) {
      joinedRooms = new Set<string>();
      this.socketRooms.set(socketId, joinedRooms);
    }
    joinedRooms.add(roomId);

    return { becameOnline: wasOffline, lastSeenAt };
  }

  trackRoomLeave(
    roomId: string,
    playerId: string,
    socketId: string,
  ): {
    readonly becameOffline: boolean;
    readonly lastSeenAt: string;
  } {
    const lastSeenAt = this.touchPresence();
    this.socketRooms.get(socketId)?.delete(roomId);
    if (this.socketRooms.get(socketId)?.size === 0) {
      this.socketRooms.delete(socketId);
    }

    const playersMap = this.roomSockets.get(roomId);
    const sockets = playersMap?.get(playerId);
    if (!sockets) {
      return { becameOffline: false, lastSeenAt };
    }

    sockets.delete(socketId);
    if (sockets.size > 0) {
      return { becameOffline: false, lastSeenAt };
    }

    playersMap?.delete(playerId);
    if (playersMap?.size === 0) {
      this.roomSockets.delete(roomId);
    }
    return { becameOffline: true, lastSeenAt };
  }

  trackSocketDisconnect(playerId: string, socketId: string): string[] {
    const rooms = this.socketRooms.get(socketId);
    if (!rooms) {
      return [];
    }
    const offlineRooms: string[] = [];
    for (const roomId of Array.from(rooms)) {
      const result = this.trackRoomLeave(roomId, playerId, socketId);
      if (result.becameOffline) {
        offlineRooms.push(roomId);
      }
    }
    this.socketRooms.delete(socketId);
    return offlineRooms;
  }

  getOnlinePlayerIds(roomId: string): string[] {
    const playersMap = this.roomSockets.get(roomId);
    return playersMap ? Array.from(playersMap.keys()) : [];
  }

  emitToRoom(roomId: string, event: string, payload: unknown): void {
    this.server?.to(toRoomChannel(roomId)).emit(event, payload);
  }

  emitToPlayer(playerId: string, event: string, payload: unknown): void {
    this.server?.to(toPlayerChannel(playerId)).emit(event, payload);
  }

  appendDrawCommand(matchId: string, turnIndex: number, command: DrawCanvasCommand): void {
    let entry = this.drawCanvasByMatch.get(matchId);
    if (!entry || entry.turnIndex !== turnIndex) {
      entry = { turnIndex, commands: [] };
      this.drawCanvasByMatch.set(matchId, entry);
      if (this.drawCanvasByMatch.size > MAX_CANVAS_MATCHES) {
        const oldestKey = this.drawCanvasByMatch.keys().next().value;
        if (oldestKey) {
          this.drawCanvasByMatch.delete(oldestKey);
        }
      }
    }
    if (command.kind === 'clear') {
      entry.commands = [];
      return;
    }
    if (command.kind === 'undo') {
      entry.commands.pop();
      return;
    }
    if (entry.commands.length < MAX_CANVAS_COMMANDS_PER_TURN) {
      entry.commands.push(command);
    }
  }

  getDrawCanvas(matchId: string): {
    readonly turnIndex: number;
    readonly commands: readonly DrawCanvasCommand[];
  } {
    const entry = this.drawCanvasByMatch.get(matchId);
    if (!entry) {
      return { turnIndex: 0, commands: [] };
    }
    return { turnIndex: entry.turnIndex, commands: entry.commands };
  }

  clearDrawCanvas(matchId: string): void {
    this.drawCanvasByMatch.delete(matchId);
  }

  private pruneExpiredSeatRequests(roomId: string): SeatChangeRequestPublic[] {
    const existing = this.seatRequestsByRoom.get(roomId);
    if (!existing || existing.length === 0) {
      return [];
    }
    const nowMs = Date.now();
    const alive = existing.filter((req) => Date.parse(req.expiresAt) > nowMs);
    if (alive.length === 0) {
      this.seatRequestsByRoom.delete(roomId);
    } else if (alive.length !== existing.length) {
      this.seatRequestsByRoom.set(roomId, alive);
    }
    return alive;
  }

  getPendingSeatRequests(roomId: string): SeatChangeRequestPublic[] {
    return [...this.pruneExpiredSeatRequests(roomId)];
  }

  addPendingSeatRequest(req: SeatChangeRequestPublic): SeatChangeRequestPublic[] {
    const alive = this.pruneExpiredSeatRequests(req.roomId);
    const next = [...alive, req];
    const trimmed =
      next.length > MAX_SEAT_REQUESTS_PER_ROOM
        ? next.slice(next.length - MAX_SEAT_REQUESTS_PER_ROOM)
        : next;
    this.seatRequestsByRoom.set(req.roomId, trimmed);
    return [...trimmed];
  }

  removePendingSeatRequest(
    roomId: string,
    requestId: string,
  ): {
    readonly removed: SeatChangeRequestPublic | null;
    readonly remaining: SeatChangeRequestPublic[];
  } {
    const alive = this.pruneExpiredSeatRequests(roomId);
    const removed = alive.find((r) => r.id === requestId) ?? null;
    if (!removed) {
      return { removed: null, remaining: [...alive] };
    }
    const remaining = alive.filter((r) => r.id !== requestId);
    if (remaining.length === 0) {
      this.seatRequestsByRoom.delete(roomId);
    } else {
      this.seatRequestsByRoom.set(roomId, remaining);
    }
    return { removed, remaining: [...remaining] };
  }

  clearSeatRequestsForPlayer(roomId: string, playerId: string): SeatChangeRequestPublic[] {
    const alive = this.pruneExpiredSeatRequests(roomId);
    if (alive.length === 0) {
      return [];
    }
    const remaining = alive.filter(
      (r) => r.requesterPlayerId !== playerId && r.targetPlayerId !== playerId,
    );
    if (remaining.length === 0) {
      this.seatRequestsByRoom.delete(roomId);
    } else {
      this.seatRequestsByRoom.set(roomId, remaining);
    }
    return [...remaining];
  }

  clearAllSeatRequestsForRoom(roomId: string): void {
    this.seatRequestsByRoom.delete(roomId);
  }
}

@Global()
@Module({
  providers: [RealtimeEventsBus],
  exports: [RealtimeEventsBus],
})
export class RealtimeBusModule {}
