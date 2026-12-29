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
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  CreateStageRequestSchema,
  type MatchActionResponse,
  MatchActionRequestSchema,
  type PlayerStageSessionResponse,
  type StageLeaderboardResponse,
  type StageMatchesResponse,
  type StageResponse,
  StartAttemptRequestSchema,
  type StartAttemptResponse,
  StartStageRequestSchema,
  SubmitAttemptRequestSchema,
  type SubmitAttemptResponse,
} from '@thanhgaming/contracts';
import { parseWithSchema } from '../../common/errors/domain.exception.js';
import {
  type AuthenticatedActor,
  getOrCreateRequestId,
  type RequestWithContext,
} from '../../common/http/request-context.js';
import { RateLimiterService } from '../../common/security/rate-limiter.service.js';
import { CurrentActor, RequireAuthGuard } from '../auth/auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { MatchSchedulerService } from './match-scheduler.service.js';
import { TournamentsService } from './tournaments.service.js';

@Controller()
export class TournamentsController {
  constructor(
    @Inject(TournamentsService) private readonly tournamentsService: TournamentsService,
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
  ) {}

  @Post('tournaments/:tournamentId/stages')
  @UseGuards(RequireAuthGuard)
  async createStage(
    @Param('tournamentId') tournamentId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<StageResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(CreateStageRequestSchema, body);
    const stage = await this.tournamentsService.addStage(tournamentId, actor, input);
    return { data: stage, meta: { requestId } };
  }

  @Delete('tournaments/:tournamentId/stages/:stageId')
  @UseGuards(RequireAuthGuard)
  async deleteStage(
    @Param('tournamentId') tournamentId: string,
    @Param('stageId') stageId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ) {
    const requestId = getOrCreateRequestId(req);
    const result = await this.tournamentsService.removeStage(tournamentId, stageId, actor);
    return { data: result, meta: { requestId } };
  }

  @Post('stages/:stageId/start')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async startStage(
    @Param('stageId') stageId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<StageResponse> {
    const requestId = getOrCreateRequestId(req);
    const input = parseWithSchema(StartStageRequestSchema, body ?? {});
    const started = await this.tournamentsService.startStage(
      stageId,
      actor,
      requestId,
      input.countdownSeconds,
    );
    return { data: started, meta: { requestId } };
  }

  @Post('stages/:stageId/finalize')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async finalizeStage(
    @Param('stageId') stageId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ): Promise<StageResponse> {
    const requestId = getOrCreateRequestId(req);
    const finalized = await this.tournamentsService.finalizeStage(stageId, actor, requestId);
    return { data: finalized, meta: { requestId } };
  }

  @Post('rooms/:roomId/rematch')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async rematchRoom(
    @Param('roomId') roomId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ) {
    const result = await this.tournamentsService.resetRoomForRematch(roomId, actor);
    return { data: result, meta: { requestId: getOrCreateRequestId(req) } };
  }

  @Get('stages/:stageId/matches')
  async listMatches(
    @Param('stageId') stageId: string,
    @Req() req: RequestWithContext,
  ): Promise<StageMatchesResponse> {
    const viewer = await this.authService.resolveOptionalActor(req);
    const matches = await this.tournamentsService.listStageMatches(stageId, viewer);
    return { data: matches, meta: { requestId: getOrCreateRequestId(req) } };
  }

  @Post('matches/:matchId/actions')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async submitMatchAction(
    @Param('matchId') matchId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<MatchActionResponse> {
    this.rateLimiter.consumeOrThrow(
      `http:match-action:${actor.player.id}`,
      80,
      10_000,
      'Thao tác quá nhanh, vui lòng chậm lại một chút.',
    );
    const input = parseWithSchema(MatchActionRequestSchema, body);
    const view = await this.tournamentsService.submitMatchAction(matchId, actor, input);
    return { data: view, meta: { requestId: getOrCreateRequestId(req) } };
  }

  @Get('stages/:stageId/my-session')
  @UseGuards(RequireAuthGuard)
  async getMyStageSession(
    @Param('stageId') stageId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Req() req: RequestWithContext,
  ): Promise<PlayerStageSessionResponse> {
    const session = await this.tournamentsService.getPlayerStageSession(stageId, actor);
    return { data: session, meta: { requestId: getOrCreateRequestId(req) } };
  }

  @Post('stages/:stageId/attempts')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async startAttempt(
    @Param('stageId') stageId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<StartAttemptResponse> {
    this.rateLimiter.consumeOrThrow(
      `http:attempt-start:${actor.player.id}`,
      15,
      30_000,
      'Bạn mở lượt chơi quá nhanh, vui lòng chờ vài giây.',
    );
    const input = parseWithSchema(StartAttemptRequestSchema, body);
    const started = await this.tournamentsService.startPlayerAttempt(
      stageId,
      actor,
      input.idempotencyKey,
    );
    return { data: started, meta: { requestId: getOrCreateRequestId(req) } };
  }

  @Post('attempts/:attemptId/submit')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard)
  async submitAttempt(
    @Param('attemptId') attemptId: string,
    @CurrentActor() actor: AuthenticatedActor,
    @Body() body: unknown,
    @Req() req: RequestWithContext,
  ): Promise<SubmitAttemptResponse> {
    this.rateLimiter.consumeOrThrow(
      `http:attempt-submit:${actor.player.id}`,
      15,
      30_000,
      'Bạn gửi kết quả quá nhanh, vui lòng chờ vài giây.',
    );
    const input = parseWithSchema(SubmitAttemptRequestSchema, body);
    const result = await this.tournamentsService.submitPlayerAttempt(
      attemptId,
      actor,
      input.idempotencyKey,
      input.submission,
    );
    return { data: result, meta: { requestId: getOrCreateRequestId(req) } };
  }

  @Get('stages/:stageId/leaderboard')
  async getLeaderboard(
    @Param('stageId') stageId: string,
    @Req() req: RequestWithContext,
  ): Promise<StageLeaderboardResponse> {
    const viewer = await this.authService.resolveOptionalActor(req);
    const board = await this.tournamentsService.getStageLeaderboard(stageId, viewer);
    return { data: board, meta: { requestId: getOrCreateRequestId(req) } };
  }
}

@Module({
  controllers: [TournamentsController],
  providers: [TournamentsService, MatchSchedulerService],
  exports: [TournamentsService, MatchSchedulerService],
})
export class TournamentsModule {}
