import { Global, Injectable, Module } from '@nestjs/common';
import type { Server } from 'socket.io';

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
  // playerId -> ISO timestamp
  private readonly lastSeenByPlayer = new Map<string, string>();

  bindServer(server: Server): void {
    this.server = server;
  }

  touchPresence(playerId: string): string {
    const now = new Date().toISOString();
    this.lastSeenByPlayer.set(playerId, now);
    if (this.lastSeenByPlayer.size > 10_000) {
      const oldestKey = this.lastSeenByPlayer.keys().next().value;
      if (oldestKey !== undefined) {
        this.lastSeenByPlayer.delete(oldestKey);
      }
    }
    return now;
  }

  trackRoomJoin(
    roomId: string,
    playerId: string,
    socketId: string,
  ): {
    readonly becameOnline: boolean;
    readonly lastSeenAt: string;
  } {
    const lastSeenAt = this.touchPresence(playerId);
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
    const lastSeenAt = this.touchPresence(playerId);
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
}

@Global()
@Module({
  providers: [RealtimeEventsBus],
  exports: [RealtimeEventsBus],
})
export class RealtimeBusModule {}
