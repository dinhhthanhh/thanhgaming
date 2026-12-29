import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  AddBotRequestSchema,
  CreateRoomRequestSchema,
  CreateSeatChangeRequestSchema,
  JoinRoomRequestSchema,
  type JoinRoomResponse,
  ModerationActionRequestSchema,
  type MyActiveRoomResponse,
  type PublicRoomsListResponse,
  PublicRoomsQuerySchema,
  RespondSeatChangeRequestSchema,
  type RoomMemberMutationResponse,
  type RoomMembersPageResponse,
  RoomMembersQuerySchema,
  type RoomResponse,
  type RoomSnapshotResponse,
  type SeatChangeCancelResponse,
  type SeatChangeRequestResponse,
  type SeatChangeRespondResponse,
  SetReadyRequestSchema,
  SwitchSeatRequestSchema,
  UpdateMemberRoleRequestSchema,
} from '@thanhgaming/contracts';
import type { Response } from 'express';
import { parseWithSchema } from '../../common/errors/domain.exception.js';
import {
  type AuthenticatedActor,
  getClientIp,
  getOrCreateRequestId,
  type RequestWithContext,
} from '../../common/http/request-context.js';
import { CurrentActor, RequireAuthGuard } from '../auth/auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { TokenService } from '../auth/token.service.js';
import { RoomsService } from './rooms.service.js';

@Controller('rooms')
export class RoomsController {
  constructor(
    @Inject(RoomsService) private readonly roomsService: RoomsService,
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(TokenService) private readonly tokenService: TokenService,
  ) {}

  @Post()
  async createRoom(
    @Body() body: unknown,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RoomResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(CreateRoomRequestSchema, body, { missingPlayModeCode: true });
    const existingActor = await this.authService.resolveOptionalActor(req);
    const created = await this.roomsService.createRoom({
      existingActor,
      input,
      clientIp: getClientIp(req),
      requestId,
    });
    if (created.issuedGuestJwt) {
      this.tokenService.setGuestCookie(res, created.issuedGuestJwt, req);
    }
    return { data: created.room, meta: { requestId } };
  }

  @Post('join')
  @HttpCode(HttpStatus.OK)
  async joinRoom(
    @Body() body: unknown,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<JoinRoomResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(JoinRoomRequestSchema, body);
    const existingActor = await this.authService.resolveOptionalActor(req);

    const joined = await this.roomsService.joinRoom({
      existingActor,
      input,
      clientIp: getClientIp(req),
    });

    if (joined.issuedGuestJwt) {
      this.tokenService.setGuestCookie(res, joined.issuedGuestJwt, req);
    }

    return {
      data: {
        room: joined.room,
        player: joined.player,
        membership: joined.membership,
        autoSeatedAsSpectator: joined.autoSeatedAsSpectator,
      },
      meta: { requestId },
    };
  }

  @Get('public')
  async listPublicRooms(
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: RequestWithContext,
  ): Promise<PublicRoomsListResponse> {
    const requestId = getOrCreateRequestId(req);
    const query = parseWithSchema(PublicRoomsQuerySchema, rawQuery ?? {});
    const rooms = await this.roomsService.listPublicRooms(query);
    return { data: rooms, meta: { requestId } };
  }

  @Get('my-active')
  async getMyActiveRoom(@Req() req: RequestWithContext): Promise<MyActiveRoomResponse> {
    const requestId = getOrCreateRequestId(req);
    const viewer = await this.authService.resolveOptionalActor(req);
    const room = await this.roomsService.getMyActiveHostedRoom(viewer);
    return { data: room, meta: { requestId } };
  }

  @Get(':roomId')
  async getRoom(
    @Param('roomId') roomId: string,
    @Req() req: RequestWithContext,
  ): Promise<RoomResponse> {
    const requestId = getOrCreateRequestId(req);
    const viewer = await this.authService.resolveOptionalActor(req);
    const room = await this.roomsService.getRoomSummary(roomId, viewer);
    return { data: room, meta: { requestId } };
  }

  @Get(':roomId/snapshot')
  async getRoomSnapshot(
    @Param('roomId') roomId: string,
    @Req() req: RequestWithContext,
  ): Promise<RoomSnapshotResponse> {
    const requestId = getOrCreateRequestId(req);
    const viewer = await this.authService.resolveOptionalActor(req);
    const snapshot = await this.roomsService.getRoomSnapshot({ roomId }, viewer);
    return { data: snapshot, meta: { requestId } };
  }

  @Post(':roomId/bots')
  @UseGuards(RequireAuthGuard)
  async addBot(
    @Param('roomId') roomId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<RoomMemberMutationResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(AddBotRequestSchema, body ?? {});
    const created = await this.roomsService.addBotMember(roomId, actor, input.displayName);
    return { data: created, meta: { requestId } };
  }

  @Delete(':roomId/bots/:botPlayerId')
  @UseGuards(RequireAuthGuard)
  async removeBot(
    @Param('roomId') roomId: string,
    @Param('botPlayerId') botPlayerId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ) {
    const requestId = getOrCreateRequestId(req);
    const result = await this.roomsService.removeBotMember(roomId, botPlayerId, actor);
    return { data: result, meta: { requestId } };
  }

  @Post(':roomId/seat')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async switchSeat(
    @Param('roomId') roomId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<RoomMemberMutationResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(SwitchSeatRequestSchema, body);
    const updated = await this.roomsService.switchSeat(roomId, actor, input.seat);
    return { data: updated, meta: { requestId } };
  }

  @Post(':roomId/seat-requests')
  @UseGuards(RequireAuthGuard)
  async createSeatRequest(
    @Param('roomId') roomId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<SeatChangeRequestResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(CreateSeatChangeRequestSchema, body);
    const created = await this.roomsService.createSeatChangeRequest(roomId, actor, input);
    return { data: created, meta: { requestId } };
  }

  @Post(':roomId/seat-requests/:requestId/respond')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async respondSeatRequest(
    @Param('roomId') roomId: string,
    @Param('requestId') seatRequestId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<SeatChangeRespondResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(RespondSeatChangeRequestSchema, body);
    const result = await this.roomsService.respondSeatChangeRequest(
      roomId,
      seatRequestId,
      actor,
      input.decision,
    );
    return { data: result, meta: { requestId } };
  }

  @Delete(':roomId/seat-requests/:requestId')
  @UseGuards(RequireAuthGuard)
  async cancelSeatRequest(
    @Param('roomId') roomId: string,
    @Param('requestId') seatRequestId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ): Promise<SeatChangeCancelResponse> {
    const requestId = getOrCreateRequestId(req);
    const result = await this.roomsService.cancelSeatChangeRequest(roomId, seatRequestId, actor);
    return { data: result, meta: { requestId } };
  }

  @Post(':roomId/ready')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async setReady(
    @Param('roomId') roomId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<RoomMemberMutationResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(SetReadyRequestSchema, body);
    const updated = await this.roomsService.setMemberReady(roomId, actor, input.ready);
    return { data: updated, meta: { requestId } };
  }

  @Get(':roomId/members')
  async listMembers(
    @Param('roomId') roomId: string,
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: RequestWithContext,
  ): Promise<RoomMembersPageResponse> {
    const requestId = getOrCreateRequestId(req);
    const query = parseWithSchema(RoomMembersQuerySchema, rawQuery);
    const viewer = await this.authService.resolveOptionalActor(req);
    const page = await this.roomsService.listRoomMembers(roomId, viewer, query);
    return {
      data: page.items,
      nextCursor: page.nextCursor,
      meta: { requestId },
    };
  }

  @Post(':roomId/leave')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async leaveRoom(
    @Param('roomId') roomId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ): Promise<RoomMemberMutationResponse> {
    const member = await this.roomsService.leaveRoom(roomId, actor);
    return { data: member, meta: { requestId: getOrCreateRequestId(req) } };
  }

  @Post(':roomId/close')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async closeRoom(
    @Param('roomId') roomId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<RoomResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(ModerationActionRequestSchema, body ?? {});
    const closed = await this.roomsService.closeRoom(roomId, actor, input.reason, requestId);
    return { data: closed, meta: { requestId } };
  }

  @Post(':roomId/members/:playerId/kick')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async kickMember(
    @Param('roomId') roomId: string,
    @Param('playerId') playerId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<RoomMemberMutationResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(ModerationActionRequestSchema, body ?? {});
    const updated = await this.roomsService.moderateMember({
      roomId,
      targetPlayerId: playerId,
      actor,
      action: 'kick',
      reason: input.reason,
      requestId,
    });
    return { data: updated, meta: { requestId } };
  }

  @Post(':roomId/members/:playerId/ban')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async banMember(
    @Param('roomId') roomId: string,
    @Param('playerId') playerId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<RoomMemberMutationResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(ModerationActionRequestSchema, body ?? {});
    const updated = await this.roomsService.moderateMember({
      roomId,
      targetPlayerId: playerId,
      actor,
      action: 'ban',
      reason: input.reason,
      requestId,
    });
    return { data: updated, meta: { requestId } };
  }

  @Patch(':roomId/members/:playerId/role')
  @UseGuards(RequireAuthGuard)
  async updateMemberRole(
    @Param('roomId') roomId: string,
    @Param('playerId') playerId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<RoomMemberMutationResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(UpdateMemberRoleRequestSchema, body);
    const updated = await this.roomsService.updateMemberRole({
      roomId,
      targetPlayerId: playerId,
      newRole: input.role,
      actor,
      requestId,
    });
    return { data: updated, meta: { requestId } };
  }
}

@Module({
  controllers: [RoomsController],
  providers: [RoomsService],
  exports: [RoomsService],
})
export class RoomsModule {}
