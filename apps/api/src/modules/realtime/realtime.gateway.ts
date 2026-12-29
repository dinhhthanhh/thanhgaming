import { randomUUID } from 'node:crypto';
import { Inject, Module } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  MatchDrawCommandPayloadSchema,
  MatchDrawSyncPayloadSchema,
  type MatchDrawSyncResponse,
  type MatchView,
  PlayerReadySetPayloadSchema,
  PresencePingPayloadSchema,
  type RoomMemberPublic,
  type RoomReactionEvent,
  RoomReactionPayloadSchema,
  type RoomSnapshot,
  RoomSubscribePayloadSchema,
  RoomUnsubscribePayloadSchema,
  type SocketAck,
  SocketMatchActionPayloadSchema,
} from '@thanhgaming/contracts';
import type { Server, Socket } from 'socket.io';
import { DomainException, parseWithSchema } from '../../common/errors/domain.exception.js';
import type { AuthenticatedActor } from '../../common/http/request-context.js';
import { RateLimiterService } from '../../common/security/rate-limiter.service.js';
import { AuthService } from '../auth/auth.service.js';
import { RoomsModule } from '../rooms/rooms.module.js';
import { RoomsService } from '../rooms/rooms.service.js';
import { TournamentsModule } from '../tournaments/tournaments.module.js';
import { TournamentsService } from '../tournaments/tournaments.service.js';
import { RealtimeEventsBus, toPlayerChannel, toRoomChannel } from './realtime-bus.service.js';

interface SocketState {
  actor?: AuthenticatedActor;
}

type AuthenticatedSocket = Socket<
  Record<string, (...args: unknown[]) => void>,
  Record<string, (...args: unknown[]) => void>,
  Record<string, (...args: unknown[]) => void>,
  SocketState
>;

function formatSocketError(err: unknown): SocketAck<never> {
  const requestId = randomUUID();
  if (err instanceof DomainException) {
    return {
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        requestId,
      },
    };
  }
  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Có lỗi xảy ra trên máy chủ, vui lòng thử lại.',
      requestId,
    },
  };
}

@WebSocketGateway({
  path: '/socket.io',
  transports: ['websocket', 'polling'],
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer()
  declare server: Server;

  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(RoomsService) private readonly roomsService: RoomsService,
    @Inject(TournamentsService) private readonly tournamentsService: TournamentsService,
    @Inject(RealtimeEventsBus) private readonly realtimeBus: RealtimeEventsBus,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
  ) {}

  afterInit(server: Server): void {
    this.realtimeBus.bindServer(server);

    server.use((socket: AuthenticatedSocket, next) => {
      const authPayload = socket.handshake.auth as Record<string, unknown> | undefined;
      const rawToken =
        typeof authPayload?.['token'] === 'string' ? authPayload['token'] : undefined;
      const cookieHeader = socket.handshake.headers.cookie;

      void this.authService
        .authenticateHandshake({ rawToken, cookieHeader })
        .then((actor) => {
          socket.data.actor = actor;
          next();
        })
        .catch((err: unknown) => {
          const code = err instanceof DomainException ? err.code : 'AUTH_REQUIRED';
          const error = new Error(code);
          next(error);
        });
    });
  }

  handleDisconnect(client: AuthenticatedSocket): void {
    const actor = client.data.actor;
    if (!actor) {
      return;
    }
    const offlineRooms = this.realtimeBus.trackSocketDisconnect(actor.player.id, client.id);
    const lastSeenAt = new Date().toISOString();
    for (const roomId of offlineRooms) {
      this.realtimeBus.emitToRoom(roomId, 'room:presence', {
        roomId,
        playerId: actor.player.id,
        onlineStatus: 'offline',
        lastSeenAt,
      });
    }
  }

  private guardSocketActor(client: AuthenticatedSocket): AuthenticatedActor {
    const actor = client.data.actor;
    if (!actor) {
      throw new DomainException('AUTH_REQUIRED', 'Kết nối chưa được xác thực.', 401);
    }
    this.rateLimiter.consumeOrThrow(
      `ws:cmd:${actor.player.id}`,
      30,
      10_000,
      'Thao tác quá nhanh, vui lòng chậm lại một chút.',
    );
    return actor;
  }

  @SubscribeMessage('room:subscribe')
  async onRoomSubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<SocketAck<RoomSnapshot>> {
    try {
      const actor = this.guardSocketActor(client);
      const input = parseWithSchema(RoomSubscribePayloadSchema, rawBody ?? {});
      const snapshot = await this.roomsService.getRoomSnapshot(
        { roomId: input.roomId, roomCode: input.roomCode },
        actor,
      );

      const isAdmin =
        actor.platformRoles.includes('admin') || actor.platformRoles.includes('super_admin');
      if (snapshot.room.viewerRole === null && !isAdmin) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Bạn cần vào phòng trước khi kết nối trực tiếp.',
          403,
        );
      }

      const roomId = snapshot.room.id;
      await Promise.all([
        client.join(toRoomChannel(roomId)),
        client.join(toPlayerChannel(actor.player.id)),
      ]);
      const presence = this.realtimeBus.trackRoomJoin(roomId, actor.player.id, client.id);

      const updatedSnapshot: RoomSnapshot = {
        ...snapshot,
        onlinePlayerIds: this.realtimeBus.getOnlinePlayerIds(roomId),
      };

      if (presence.becameOnline) {
        client.to(toRoomChannel(roomId)).emit('room:presence', {
          roomId,
          playerId: actor.player.id,
          onlineStatus: 'online',
          lastSeenAt: presence.lastSeenAt,
        });
      }

      return { ok: true, data: updatedSnapshot };
    } catch (err) {
      const ackErr = formatSocketError(err);
      if (!ackErr.ok) {
        client.emit('room:error', ackErr.error);
      }
      return ackErr;
    }
  }

  @SubscribeMessage('room:unsubscribe')
  async onRoomUnsubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<SocketAck<{ readonly left: true }>> {
    try {
      const actor = this.guardSocketActor(client);
      const input = parseWithSchema(RoomUnsubscribePayloadSchema, rawBody ?? {});
      await client.leave(toRoomChannel(input.roomId));
      const presence = this.realtimeBus.trackRoomLeave(input.roomId, actor.player.id, client.id);
      if (!this.realtimeBus.hasRoomsForSocket(client.id)) {
        await client.leave(toPlayerChannel(actor.player.id));
      }
      if (presence.becameOffline) {
        this.realtimeBus.emitToRoom(input.roomId, 'room:presence', {
          roomId: input.roomId,
          playerId: actor.player.id,
          onlineStatus: 'offline',
          lastSeenAt: presence.lastSeenAt,
        });
      }
      return { ok: true, data: { left: true } };
    } catch (err) {
      return formatSocketError(err);
    }
  }

  @SubscribeMessage('presence:ping')
  onPresencePing(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): SocketAck<{ readonly serverNow: string }> {
    try {
      this.guardSocketActor(client);
      parseWithSchema(PresencePingPayloadSchema, rawBody ?? {});
      const serverNow = this.realtimeBus.touchPresence();
      return { ok: true, data: { serverNow } };
    } catch (err) {
      return formatSocketError(err);
    }
  }

  @SubscribeMessage('player:ready:set')
  async onPlayerReadySet(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<SocketAck<RoomMemberPublic>> {
    try {
      const actor = this.guardSocketActor(client);
      const input = parseWithSchema(PlayerReadySetPayloadSchema, rawBody ?? {});
      const updated = await this.roomsService.setMemberReady(input.roomId, actor, input.ready);
      return { ok: true, data: updated };
    } catch (err) {
      const ackErr = formatSocketError(err);
      if (!ackErr.ok) {
        client.emit('room:error', ackErr.error);
      }
      return ackErr;
    }
  }

  @SubscribeMessage('room:reaction')
  async onRoomReaction(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<SocketAck<RoomReactionEvent>> {
    try {
      const actor = this.guardSocketActor(client);
      const input = parseWithSchema(RoomReactionPayloadSchema, rawBody ?? {});
      this.rateLimiter.consumeOrThrow(
        `ws:react:${actor.player.id}`,
        3,
        6_000,
        'Bạn thả biểu cảm hơi nhanh rồi, nghỉ vài giây nhé!',
      );
      await this.roomsService.assertActiveRoomMember(input.roomId, actor.player.id);

      const event: RoomReactionEvent = {
        id: randomUUID(),
        roomId: input.roomId,
        playerId: actor.player.id,
        displayName: actor.player.displayName,
        code: input.code,
        sentAt: new Date().toISOString(),
      };
      this.realtimeBus.emitToRoom(input.roomId, 'room:reaction', event);
      return { ok: true, data: event };
    } catch (err) {
      return formatSocketError(err);
    }
  }

  @SubscribeMessage('match:draw:command')
  async onMatchDrawCommand(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<SocketAck<{ readonly ok: true }>> {
    try {
      const actor = client.data.actor;
      if (!actor) {
        throw new DomainException('AUTH_REQUIRED', 'Kết nối chưa được xác thực.', 401);
      }
      this.rateLimiter.consumeOrThrow(
        `ws:draw:${actor.player.id}`,
        80,
        10_000,
        'Bạn vẽ hơi nhanh, thử lại sau một chút nhé!',
      );
      const input = parseWithSchema(MatchDrawCommandPayloadSchema, rawBody ?? {});
      const roomId = await this.tournamentsService.assertCanDrawInMatch(
        input.matchId,
        actor.player.id,
        input.turnIndex,
      );
      this.realtimeBus.appendDrawCommand(input.matchId, input.turnIndex, input.command);
      client.to(toRoomChannel(roomId)).emit('match:draw:command', {
        matchId: input.matchId,
        turnIndex: input.turnIndex,
        command: input.command,
      });
      return { ok: true, data: { ok: true } };
    } catch (err) {
      return formatSocketError(err);
    }
  }

  @SubscribeMessage('match:draw:sync')
  async onMatchDrawSync(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<SocketAck<MatchDrawSyncResponse>> {
    try {
      const actor = this.guardSocketActor(client);
      const input = parseWithSchema(MatchDrawSyncPayloadSchema, rawBody ?? {});
      await this.tournamentsService.getDrawCanvasAccess(input.matchId, actor);
      const canvas = this.realtimeBus.getDrawCanvas(input.matchId);
      return {
        ok: true,
        data: {
          matchId: input.matchId,
          turnIndex: canvas.turnIndex,
          commands: canvas.commands,
        },
      };
    } catch (err) {
      return formatSocketError(err);
    }
  }

  @SubscribeMessage('match:action')
  async onMatchAction(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<SocketAck<MatchView>> {
    try {
      const actor = this.guardSocketActor(client);
      const input = parseWithSchema(SocketMatchActionPayloadSchema, rawBody ?? {});
      const updated = await this.tournamentsService.submitMatchAction(input.matchId, actor, {
        idempotencyKey: input.idempotencyKey,
        expectedStateVersion: input.expectedStateVersion,
        action: input.action,
      });
      return { ok: true, data: updated };
    } catch (err) {
      const ackErr = formatSocketError(err);
      if (!ackErr.ok) {
        client.emit('match:action:rejected', ackErr.error);
      }
      return ackErr;
    }
  }
}

@Module({
  imports: [RoomsModule, TournamentsModule],
  providers: [RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
