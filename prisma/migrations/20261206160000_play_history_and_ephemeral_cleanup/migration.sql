-- CreateTable: compact per-account match history (strictly capped at 10 newest rows per logged-in player)
CREATE TABLE "player_play_histories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "player_id" UUID NOT NULL,
    "game_key" VARCHAR(80) NOT NULL,
    "game_name" VARCHAR(120) NOT NULL,
    "play_mode" "play_mode" NOT NULL,
    "room_name" VARCHAR(120) NOT NULL,
    "outcome_label" VARCHAR(60) NOT NULL,
    "is_win" BOOLEAN NOT NULL DEFAULT false,
    "score_value" DECIMAL(14,3),
    "opponent_summary" VARCHAR(160),
    "played_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_play_histories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "player_play_histories_player_recent_idx" ON "player_play_histories"("player_id", "played_at" DESC);

-- AddForeignKey
ALTER TABLE "player_play_histories"
  ADD CONSTRAINT "player_play_histories_player_id_fkey"
  FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Update child FKs from RESTRICT to CASCADE so ephemeral/closed rooms and rematch resets clean up cleanly
ALTER TABLE "match_sides" DROP CONSTRAINT "match_sides_stage_participant_id_fkey";
ALTER TABLE "match_sides"
  ADD CONSTRAINT "match_sides_stage_participant_id_fkey"
  FOREIGN KEY ("stage_participant_id") REFERENCES "stage_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "match_sides" DROP CONSTRAINT "match_sides_team_id_fkey";
ALTER TABLE "match_sides"
  ADD CONSTRAINT "match_sides_team_id_fkey"
  FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "game_action_events" DROP CONSTRAINT "game_action_events_actor_stage_participant_id_fkey";
ALTER TABLE "game_action_events"
  ADD CONSTRAINT "game_action_events_actor_stage_participant_id_fkey"
  FOREIGN KEY ("actor_stage_participant_id") REFERENCES "stage_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Defense-in-depth RLS for player_play_histories
ALTER TABLE public.player_play_histories ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.player_play_histories FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.player_play_histories FROM authenticated;
  END IF;
END $$;
