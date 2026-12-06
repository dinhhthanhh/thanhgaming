-- Migration: 20261206102500_init_foundation
-- Generated from prisma/schema.prisma + prisma/sql/mode_invariants_and_rls.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "platform_role" AS ENUM ('admin', 'super_admin');

-- CreateEnum
CREATE TYPE "room_visibility" AS ENUM ('private', 'unlisted', 'public');

-- CreateEnum
CREATE TYPE "room_status" AS ENUM ('draft', 'waiting', 'running', 'finished', 'cancelled', 'expired');

-- CreateEnum
CREATE TYPE "room_member_role" AS ENUM ('owner', 'co_host', 'referee', 'player', 'spectator');

-- CreateEnum
CREATE TYPE "room_member_status" AS ENUM ('active', 'left', 'kicked', 'banned');

-- CreateEnum
CREATE TYPE "tournament_status" AS ENUM ('draft', 'registration_open', 'ready', 'running', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "play_mode" AS ENUM ('head_to_head', 'elimination', 'score_attack');

-- CreateEnum
CREATE TYPE "participant_format" AS ENUM ('solo', 'one_vs_one', 'two_vs_two', 'free_for_all', 'team_vs_team');

-- CreateEnum
CREATE TYPE "game_execution_model" AS ENUM ('server_authoritative_turn_based', 'server_authoritative_realtime', 'client_completion_verified', 'client_timed_verified');

-- CreateEnum
CREATE TYPE "result_validation_strategy" AS ENUM ('server_authoritative', 'seeded_action_replay', 'deterministic_replay', 'plausibility_checks');

-- CreateEnum
CREATE TYPE "stage_type" AS ENUM ('head_to_head_bracket', 'completion_elimination', 'score_leaderboard');

-- CreateEnum
CREATE TYPE "stage_status" AS ENUM ('draft', 'ready', 'countdown', 'running', 'paused', 'closing', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "participant_status" AS ENUM ('registered', 'active', 'qualified', 'eliminated', 'withdrawn', 'disqualified');

-- CreateEnum
CREATE TYPE "match_status" AS ENUM ('pending', 'ready', 'countdown', 'in_progress', 'completed', 'bye', 'cancelled');

-- CreateEnum
CREATE TYPE "match_outcome" AS ENUM ('side_win', 'draw', 'forfeit', 'no_contest');

-- CreateEnum
CREATE TYPE "session_scope" AS ENUM ('participant', 'team', 'match');

-- CreateEnum
CREATE TYPE "game_session_status" AS ENUM ('created', 'started', 'submitted', 'validated', 'rejected', 'expired', 'abandoned');

-- CreateEnum
CREATE TYPE "attempt_status" AS ENUM ('created', 'started', 'submitted', 'validated', 'rejected', 'expired', 'abandoned');

-- CreateTable
CREATE TABLE "players" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "auth_user_id" UUID,
    "guest_token_hash" TEXT,
    "recovery_code_hash" TEXT,
    "display_name" VARCHAR(32) NOT NULL,
    "avatar_url" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "upgraded_at" TIMESTAMPTZ(6),

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "auth_user_id" UUID NOT NULL,
    "role" "platform_role" NOT NULL,
    "granted_by" UUID,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "admin_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "games" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "game_key" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "category" VARCHAR(60),
    "thumbnail_url" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "games_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "game_id" UUID NOT NULL,
    "version" VARCHAR(40) NOT NULL,
    "supported_play_modes" "play_mode"[],
    "supported_formats" "participant_format"[],
    "execution_model" "game_execution_model" NOT NULL,
    "validation_strategy" "result_validation_strategy" NOT NULL,
    "min_players" INTEGER NOT NULL DEFAULT 1,
    "max_players" INTEGER NOT NULL DEFAULT 1,
    "ruleset_schema" JSONB NOT NULL DEFAULT '{}',
    "requires_realtime_sync" BOOLEAN NOT NULL DEFAULT false,
    "config_schema" JSONB NOT NULL,
    "result_schema" JSONB NOT NULL,
    "default_config" JSONB NOT NULL DEFAULT '{}',
    "client_entry" VARCHAR(200) NOT NULL,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rooms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "room_code" VARCHAR(12) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "visibility" "room_visibility" NOT NULL DEFAULT 'private',
    "password_hash" TEXT,
    "owner_player_id" UUID NOT NULL,
    "play_mode" "play_mode" NOT NULL,
    "status" "room_status" NOT NULL DEFAULT 'waiting',
    "max_players" INTEGER NOT NULL DEFAULT 100,
    "allow_guests" BOOLEAN NOT NULL DEFAULT true,
    "allow_spectators" BOOLEAN NOT NULL DEFAULT true,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_members" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "room_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "role" "room_member_role" NOT NULL DEFAULT 'player',
    "status" "room_member_status" NOT NULL DEFAULT 'active',
    "is_ready" BOOLEAN NOT NULL DEFAULT false,
    "connected_at" TIMESTAMPTZ(6),
    "last_seen_at" TIMESTAMPTZ(6),
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournaments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "room_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "play_mode" "play_mode" NOT NULL,
    "status" "tournament_status" NOT NULL DEFAULT 'draft',
    "registration_opens_at" TIMESTAMPTZ(6),
    "registration_closes_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_by_player_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tournaments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_stages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tournament_id" UUID NOT NULL,
    "stage_number" INTEGER NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "game_version_id" UUID NOT NULL,
    "stage_type" "stage_type" NOT NULL,
    "play_mode" "play_mode" NOT NULL,
    "participant_format" "participant_format" NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "max_attempts" SMALLINT NOT NULL DEFAULT 1,
    "game_config" JSONB NOT NULL DEFAULT '{}',
    "scoring_rule" JSONB NOT NULL,
    "advancement_rule" JSONB NOT NULL,
    "tie_break_rule" JSONB NOT NULL DEFAULT '{"policy":"strict_quota"}',
    "status" "stage_status" NOT NULL DEFAULT 'draft',
    "config_version" INTEGER NOT NULL DEFAULT 1,
    "config_locked_at" TIMESTAMPTZ(6),
    "scheduled_start_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "deadline_at" TIMESTAMPTZ(6),
    "paused_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tournament_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_participants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tournament_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "status" "participant_status" NOT NULL DEFAULT 'registered',
    "seed" INTEGER,
    "total_points" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "final_rank" INTEGER,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tournament_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stage_participants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stage_id" UUID NOT NULL,
    "tournament_participant_id" UUID NOT NULL,
    "status" "participant_status" NOT NULL DEFAULT 'active',
    "seed" INTEGER,
    "qualified_at" TIMESTAMPTZ(6),
    "eliminated_at" TIMESTAMPTZ(6),
    "elimination_reason" VARCHAR(80),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stage_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stage_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "seed" INTEGER,
    "is_locked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_members" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "team_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "stage_participant_id" UUID NOT NULL,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stage_id" UUID NOT NULL,
    "round_number" INTEGER NOT NULL,
    "match_number" INTEGER NOT NULL,
    "status" "match_status" NOT NULL DEFAULT 'pending',
    "winner_side_no" SMALLINT,
    "outcome" "match_outcome",
    "end_reason" VARCHAR(80),
    "scheduled_start_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_sides" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "match_id" UUID NOT NULL,
    "side_no" SMALLINT NOT NULL,
    "stage_participant_id" UUID,
    "team_id" UUID,
    "score" DECIMAL(14,3),
    "is_winner" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "match_sides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stage_id" UUID NOT NULL,
    "scope" "session_scope" NOT NULL,
    "stage_participant_id" UUID,
    "team_id" UUID,
    "match_id" UUID,
    "game_version_id" UUID NOT NULL,
    "public_seed" JSONB,
    "private_context" JSONB NOT NULL DEFAULT '{}',
    "public_config" JSONB NOT NULL DEFAULT '{}',
    "status" "game_session_status" NOT NULL DEFAULT 'created',
    "authoritative_state" JSONB,
    "state_version" INTEGER NOT NULL DEFAULT 0,
    "turn_stage_participant_id" UUID,
    "turn_deadline_at" TIMESTAMPTZ(6),
    "state_hash" VARCHAR(128),
    "started_at" TIMESTAMPTZ(6),
    "deadline_at" TIMESTAMPTZ(6),
    "submitted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_action_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "actor_stage_participant_id" UUID NOT NULL,
    "idempotency_key" UUID NOT NULL,
    "expected_state_version" INTEGER NOT NULL,
    "resulting_state_version" INTEGER NOT NULL,
    "action_type" VARCHAR(80) NOT NULL,
    "action_payload" JSONB NOT NULL,
    "resulting_state_hash" VARCHAR(128),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_action_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "attempt_number" SMALLINT NOT NULL,
    "idempotency_key" UUID NOT NULL,
    "status" "attempt_status" NOT NULL DEFAULT 'created',
    "raw_submission" JSONB,
    "validated_result" JSONB,
    "normalized_metrics" JSONB,
    "score" DECIMAL(14,3),
    "elapsed_ms" INTEGER,
    "validation_code" VARCHAR(80),
    "validation_message" TEXT,
    "started_at" TIMESTAMPTZ(6),
    "submitted_at" TIMESTAMPTZ(6),
    "server_received_at" TIMESTAMPTZ(6),
    "validated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stage_results" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stage_id" UUID NOT NULL,
    "stage_participant_id" UUID NOT NULL,
    "rank" INTEGER NOT NULL,
    "score" DECIMAL(14,3),
    "metrics" JSONB NOT NULL DEFAULT '{}',
    "qualified" BOOLEAN NOT NULL DEFAULT false,
    "result_status" VARCHAR(24) NOT NULL DEFAULT 'VALID',
    "tie_break_snapshot" JSONB NOT NULL DEFAULT '{}',
    "adjudicated_by" UUID,
    "adjudicated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stage_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_player_id" UUID,
    "actor_auth_user_id" UUID,
    "actor_type" VARCHAR(24) NOT NULL,
    "room_id" UUID,
    "tournament_id" UUID,
    "stage_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "reason" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "request_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "aggregate_type" VARCHAR(50) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "event_type" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(6),
    "publish_attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "players_auth_user_id_key" ON "players"("auth_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "players_guest_token_hash_key" ON "players"("guest_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "players_recovery_code_hash_key" ON "players"("recovery_code_hash");

-- CreateIndex
CREATE INDEX "admin_roles_user_idx" ON "admin_roles"("auth_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_roles_auth_user_id_role_key" ON "admin_roles"("auth_user_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "games_game_key_key" ON "games"("game_key");

-- CreateIndex
CREATE INDEX "game_versions_published_idx" ON "game_versions"("game_id", "is_published");

-- CreateIndex
CREATE INDEX "game_versions_play_modes_gin_idx" ON "game_versions" USING GIN ("supported_play_modes");

-- CreateIndex
CREATE INDEX "game_versions_formats_gin_idx" ON "game_versions" USING GIN ("supported_formats");

-- CreateIndex
CREATE UNIQUE INDEX "game_versions_game_id_version_key" ON "game_versions"("game_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_room_code_key" ON "rooms"("room_code");

-- CreateIndex
CREATE INDEX "rooms_owner_idx" ON "rooms"("owner_player_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "rooms_visibility_status_idx" ON "rooms"("visibility", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "room_members_room_status_idx" ON "room_members"("room_id", "status", "role");

-- CreateIndex
CREATE INDEX "room_members_player_idx" ON "room_members"("player_id", "joined_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "room_members_room_id_player_id_key" ON "room_members"("room_id", "player_id");

-- CreateIndex
CREATE UNIQUE INDEX "tournaments_room_id_key" ON "tournaments"("room_id");

-- CreateIndex
CREATE INDEX "tournaments_status_idx" ON "tournaments"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "tournament_stages_order_idx" ON "tournament_stages"("tournament_id", "stage_number");

-- CreateIndex
CREATE INDEX "tournament_stages_status_idx" ON "tournament_stages"("status", "scheduled_start_at");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_stages_tournament_id_stage_number_key" ON "tournament_stages"("tournament_id", "stage_number");

-- CreateIndex
CREATE INDEX "tournament_participants_rank_idx" ON "tournament_participants"("tournament_id", "final_rank");

-- CreateIndex
CREATE INDEX "tournament_participants_status_idx" ON "tournament_participants"("tournament_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_participants_tournament_id_player_id_key" ON "tournament_participants"("tournament_id", "player_id");

-- CreateIndex
CREATE INDEX "stage_participants_status_idx" ON "stage_participants"("stage_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stage_participants_stage_id_tournament_participant_id_key" ON "stage_participants"("stage_id", "tournament_participant_id");

-- CreateIndex
CREATE UNIQUE INDEX "teams_id_stage_id_key" ON "teams"("id", "stage_id");

-- CreateIndex
CREATE INDEX "team_members_team_idx" ON "team_members"("team_id");

-- CreateIndex
CREATE UNIQUE INDEX "team_members_stage_id_stage_participant_id_key" ON "team_members"("stage_id", "stage_participant_id");

-- CreateIndex
CREATE INDEX "matches_stage_round_idx" ON "matches"("stage_id", "round_number", "match_number");

-- CreateIndex
CREATE UNIQUE INDEX "matches_stage_id_round_number_match_number_key" ON "matches"("stage_id", "round_number", "match_number");

-- CreateIndex
CREATE INDEX "match_sides_participant_idx" ON "match_sides"("stage_participant_id");

-- CreateIndex
CREATE INDEX "match_sides_team_idx" ON "match_sides"("team_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_sides_match_id_side_no_key" ON "match_sides"("match_id", "side_no");

-- CreateIndex
CREATE INDEX "game_sessions_stage_status_idx" ON "game_sessions"("stage_id", "status");

-- CreateIndex
CREATE INDEX "game_sessions_participant_idx" ON "game_sessions"("stage_participant_id");

-- CreateIndex
CREATE INDEX "game_action_events_session_idx" ON "game_action_events"("session_id", "sequence_number");

-- CreateIndex
CREATE UNIQUE INDEX "game_action_events_session_id_sequence_number_key" ON "game_action_events"("session_id", "sequence_number");

-- CreateIndex
CREATE UNIQUE INDEX "game_action_events_session_id_idempotency_key_key" ON "game_action_events"("session_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "game_attempts_idempotency_key_key" ON "game_attempts"("idempotency_key");

-- CreateIndex
CREATE INDEX "game_attempts_session_status_idx" ON "game_attempts"("session_id", "status");

-- CreateIndex
CREATE INDEX "game_attempts_received_idx" ON "game_attempts"("server_received_at");

-- CreateIndex
CREATE UNIQUE INDEX "game_attempts_session_id_attempt_number_key" ON "game_attempts"("session_id", "attempt_number");

-- CreateIndex
CREATE INDEX "stage_results_leaderboard_idx" ON "stage_results"("stage_id", "rank");

-- CreateIndex
CREATE INDEX "stage_results_qualified_idx" ON "stage_results"("stage_id", "qualified", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "stage_results_stage_id_stage_participant_id_key" ON "stage_results"("stage_id", "stage_participant_id");

-- CreateIndex
CREATE UNIQUE INDEX "stage_results_stage_id_rank_key" ON "stage_results"("stage_id", "rank");

-- CreateIndex
CREATE INDEX "audit_logs_room_created_idx" ON "audit_logs"("room_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_actor_created_idx" ON "audit_logs"("actor_player_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_action_created_idx" ON "audit_logs"("action", "created_at" DESC);

-- CreateIndex
CREATE INDEX "outbox_events_pending_idx" ON "outbox_events"("published_at", "occurred_at");

-- AddForeignKey
ALTER TABLE "game_versions" ADD CONSTRAINT "game_versions_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_owner_player_id_fkey" FOREIGN KEY ("owner_player_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_members" ADD CONSTRAINT "room_members_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_members" ADD CONSTRAINT "room_members_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_created_by_player_id_fkey" FOREIGN KEY ("created_by_player_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_stages" ADD CONSTRAINT "tournament_stages_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_stages" ADD CONSTRAINT "tournament_stages_game_version_id_fkey" FOREIGN KEY ("game_version_id") REFERENCES "game_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_participants" ADD CONSTRAINT "tournament_participants_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_participants" ADD CONSTRAINT "tournament_participants_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_participants" ADD CONSTRAINT "stage_participants_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "tournament_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_participants" ADD CONSTRAINT "stage_participants_tournament_participant_id_fkey" FOREIGN KEY ("tournament_participant_id") REFERENCES "tournament_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "tournament_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_stage_id_fkey" FOREIGN KEY ("team_id", "stage_id") REFERENCES "teams"("id", "stage_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_stage_participant_id_fkey" FOREIGN KEY ("stage_participant_id") REFERENCES "stage_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "tournament_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_sides" ADD CONSTRAINT "match_sides_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_sides" ADD CONSTRAINT "match_sides_stage_participant_id_fkey" FOREIGN KEY ("stage_participant_id") REFERENCES "stage_participants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_sides" ADD CONSTRAINT "match_sides_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "tournament_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_stage_participant_id_fkey" FOREIGN KEY ("stage_participant_id") REFERENCES "stage_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_game_version_id_fkey" FOREIGN KEY ("game_version_id") REFERENCES "game_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_turn_stage_participant_id_fkey" FOREIGN KEY ("turn_stage_participant_id") REFERENCES "stage_participants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_action_events" ADD CONSTRAINT "game_action_events_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "game_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_action_events" ADD CONSTRAINT "game_action_events_actor_stage_participant_id_fkey" FOREIGN KEY ("actor_stage_participant_id") REFERENCES "stage_participants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_attempts" ADD CONSTRAINT "game_attempts_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "game_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_results" ADD CONSTRAINT "stage_results_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "tournament_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_results" ADD CONSTRAINT "stage_results_stage_participant_id_fkey" FOREIGN KEY ("stage_participant_id") REFERENCES "stage_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_results" ADD CONSTRAINT "stage_results_adjudicated_by_fkey" FOREIGN KEY ("adjudicated_by") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_player_id_fkey" FOREIGN KEY ("actor_player_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "tournament_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Supplemental PostgreSQL constraints, mode-first triggers, and Supabase RLS policies
-- derived from root `schema.sql`.
-- Append these statements to the initial Prisma migration (`prisma migrate dev --create-only --name init_foundation`)
-- once Supabase / PostgreSQL credentials are configured.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Domain CHECK constraints not natively expressed in Prisma PSL
ALTER TABLE players
  ADD CONSTRAINT players_identity_check CHECK (
    (auth_user_id IS NOT NULL AND guest_token_hash IS NULL)
    OR (auth_user_id IS NULL AND guest_token_hash IS NOT NULL)
  ),
  ADD CONSTRAINT players_display_name_check CHECK (length(trim(display_name)) BETWEEN 1 AND 32);

ALTER TABLE game_versions
  ALTER COLUMN supported_play_modes SET NOT NULL,
  ALTER COLUMN supported_formats SET NOT NULL,
  ADD CONSTRAINT game_versions_min_players_check CHECK (min_players >= 1),
  ADD CONSTRAINT game_versions_max_players_check CHECK (max_players >= min_players);

ALTER TABLE rooms
  ADD CONSTRAINT rooms_max_players_check CHECK (max_players BETWEEN 1 AND 10000);

ALTER TABLE tournament_stages
  ADD CONSTRAINT tournament_stages_stage_number_check CHECK (stage_number >= 1),
  ADD CONSTRAINT tournament_stages_duration_check CHECK (duration_seconds BETWEEN 5 AND 86400),
  ADD CONSTRAINT tournament_stages_max_attempts_check CHECK (max_attempts BETWEEN 1 AND 20);

ALTER TABLE matches
  ADD CONSTRAINT matches_round_number_check CHECK (round_number >= 1),
  ADD CONSTRAINT matches_match_number_check CHECK (match_number >= 1),
  ADD CONSTRAINT matches_winner_side_no_check CHECK (winner_side_no IS NULL OR winner_side_no >= 1);

ALTER TABLE match_sides
  ADD CONSTRAINT match_sides_side_no_check CHECK (side_no >= 1),
  ADD CONSTRAINT match_sides_entity_xor_check CHECK (
    (stage_participant_id IS NOT NULL AND team_id IS NULL)
    OR (stage_participant_id IS NULL AND team_id IS NOT NULL)
  );

ALTER TABLE game_sessions
  ADD CONSTRAINT game_sessions_state_version_check CHECK (state_version >= 0),
  ADD CONSTRAINT game_sessions_scope_entity_check CHECK (
    (scope = 'participant' AND stage_participant_id IS NOT NULL AND team_id IS NULL AND match_id IS NULL)
    OR (scope = 'team' AND stage_participant_id IS NULL AND team_id IS NOT NULL AND match_id IS NULL)
    OR (scope = 'match' AND stage_participant_id IS NULL AND team_id IS NULL AND match_id IS NOT NULL)
  );

ALTER TABLE game_action_events
  ADD CONSTRAINT game_action_events_seq_check CHECK (sequence_number >= 1),
  ADD CONSTRAINT game_action_events_expected_ver_check CHECK (expected_state_version >= 0),
  ADD CONSTRAINT game_action_events_resulting_ver_check CHECK (resulting_state_version > expected_state_version);

ALTER TABLE game_attempts
  ADD CONSTRAINT game_attempts_attempt_no_check CHECK (attempt_number >= 1),
  ADD CONSTRAINT game_attempts_elapsed_ms_check CHECK (elapsed_ms IS NULL OR elapsed_ms >= 0);

ALTER TABLE stage_results
  ADD CONSTRAINT stage_results_rank_check CHECK (rank >= 1);

ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_actor_type_check CHECK (actor_type IN ('player', 'admin', 'system'));

-- Mode-first boundary triggers
CREATE OR REPLACE FUNCTION prevent_room_play_mode_change() RETURNS trigger AS $$
BEGIN
  IF NEW.play_mode IS DISTINCT FROM OLD.play_mode THEN
    RAISE EXCEPTION 'ROOM_PLAY_MODE_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_room_play_mode_immutable ON rooms;
CREATE TRIGGER trg_room_play_mode_immutable
BEFORE UPDATE OF play_mode ON rooms
FOR EACH ROW EXECUTE FUNCTION prevent_room_play_mode_change();

CREATE OR REPLACE FUNCTION enforce_tournament_play_mode() RETURNS trigger AS $$
DECLARE room_mode play_mode;
BEGIN
  SELECT r.play_mode INTO room_mode FROM rooms r WHERE r.id = NEW.room_id;
  IF room_mode IS NULL OR NEW.play_mode IS DISTINCT FROM room_mode THEN
    RAISE EXCEPTION 'TOURNAMENT_PLAY_MODE_MUST_MATCH_ROOM' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tournament_play_mode_match_room ON tournaments;
CREATE TRIGGER trg_tournament_play_mode_match_room
BEFORE INSERT OR UPDATE OF room_id, play_mode ON tournaments
FOR EACH ROW EXECUTE FUNCTION enforce_tournament_play_mode();

CREATE OR REPLACE FUNCTION enforce_stage_game_compatibility() RETURNS trigger AS $$
DECLARE tournament_mode play_mode;
DECLARE valid_modes play_mode[];
DECLARE valid_formats participant_format[];
DECLARE expected_stage_type stage_type;
BEGIN
  SELECT t.play_mode INTO tournament_mode
  FROM tournaments t WHERE t.id = NEW.tournament_id;
  IF tournament_mode IS NULL OR NEW.play_mode IS DISTINCT FROM tournament_mode THEN
    RAISE EXCEPTION 'STAGE_PLAY_MODE_MUST_MATCH_TOURNAMENT' USING ERRCODE = '23514';
  END IF;

  SELECT gv.supported_play_modes, gv.supported_formats
  INTO valid_modes, valid_formats
  FROM game_versions gv WHERE gv.id = NEW.game_version_id AND gv.is_published = true;
  IF valid_modes IS NULL OR NOT (valid_modes @> ARRAY[NEW.play_mode]) THEN
    RAISE EXCEPTION 'GAME_MODE_INCOMPATIBLE' USING ERRCODE = '23514';
  END IF;
  IF valid_formats IS NULL OR NOT (valid_formats @> ARRAY[NEW.participant_format]) THEN
    RAISE EXCEPTION 'PARTICIPANT_FORMAT_UNSUPPORTED' USING ERRCODE = '23514';
  END IF;

  expected_stage_type := CASE NEW.play_mode
    WHEN 'head_to_head' THEN 'head_to_head_bracket'::stage_type
    WHEN 'elimination' THEN 'completion_elimination'::stage_type
    WHEN 'score_attack' THEN 'score_leaderboard'::stage_type
  END;
  IF NEW.stage_type IS DISTINCT FROM expected_stage_type THEN
    RAISE EXCEPTION 'STAGE_TYPE_DOES_NOT_MATCH_PLAY_MODE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_stage_game_compatibility ON tournament_stages;
CREATE TRIGGER trg_stage_game_compatibility
BEFORE INSERT OR UPDATE OF tournament_id, game_version_id, play_mode, participant_format, stage_type ON tournament_stages
FOR EACH ROW EXECUTE FUNCTION enforce_stage_game_compatibility();

-- Defense-in-depth RLS for Supabase Data API (all 20 tables including game_action_events)
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'players','admin_roles','games','game_versions','rooms','room_members','tournaments',
    'tournament_stages','tournament_participants','stage_participants','teams','team_members',
    'matches','match_sides','game_sessions','game_action_events','game_attempts','stage_results',
    'audit_logs','outbox_events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', tbl);
    END IF;
  END LOOP;
END $$;
