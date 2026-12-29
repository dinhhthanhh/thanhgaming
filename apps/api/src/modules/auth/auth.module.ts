import {
  Body,
  Controller,
  Delete,
  Get,
  Global,
  HttpCode,
  HttpStatus,
  Inject,
  Module,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  type MeResponse,
  type PlayHistoryListResponse,
  RegisterAccountRequestSchema,
  type RegisterAccountResponse,
  type SessionRevokedResponse,
  type SocketTokenResponse,
  UpdateProfileRequestSchema,
} from '@thanhgaming/contracts';
import type { Response } from 'express';
import { parseWithSchema } from '../../common/errors/domain.exception.js';
import {
  type AuthenticatedActor,
  getClientIp,
  getOrCreateRequestId,
  type RequestWithContext,
} from '../../common/http/request-context.js';
import { RateLimiterService } from '../../common/security/rate-limiter.service.js';
import { CurrentActor, RequireAuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { SOCKET_TICKET_TTL_SECONDS, TokenService } from './token.service.js';

@Controller()
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
  ) {}

  @Get('me')
  @UseGuards(RequireAuthGuard)
  getMe(@CurrentActor() actor: AuthenticatedActor, @Req() req: RequestWithContext): MeResponse {
    return {
      data: actor.player,
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }

  @Get('me/history')
  @UseGuards(RequireAuthGuard)
  async getMyHistory(
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ): Promise<PlayHistoryListResponse> {
    const history = await this.authService.getMyPlayHistory(actor);
    return {
      data: history,
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }

  @Patch('me')
  @UseGuards(RequireAuthGuard)
  async updateMe(
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<MeResponse> {
    const input = parseWithSchema(UpdateProfileRequestSchema, body);
    const updated = await this.authService.updateProfile(actor, input);
    return {
      data: updated,
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }

  @Delete('sessions/current')
  async revokeCurrentSession(
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionRevokedResponse> {
    await this.authService.revokeCurrentSession(req, res);
    return {
      data: { revoked: true },
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }

  @Post('sessions/register')
  async registerAccount(
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<RegisterAccountResponse> {
    const input = parseWithSchema(RegisterAccountRequestSchema, body);
    const created = await this.authService.registerHostAccount(input, getClientIp(req));
    return {
      data: created,
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }

  @Post('sessions/socket-token')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async createSocketToken(
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ): Promise<SocketTokenResponse> {
    this.rateLimiter.consumeOrThrow(
      `auth:socket-token:${actor.player.id}`,
      15,
      60_000,
      'Yêu cầu cấp phiên kết nối quá nhanh, vui lòng thử lại sau ít giây.',
    );
    const token = await this.authService.issueSocketToken(actor);
    return {
      data: {
        token,
        expiresInSeconds: SOCKET_TICKET_TTL_SECONDS,
      },
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }
}

@Global()
@Module({
  controllers: [AuthController],
  providers: [TokenService, AuthService, RequireAuthGuard],
  exports: [TokenService, AuthService, RequireAuthGuard],
})
export class AuthModule {}
