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
