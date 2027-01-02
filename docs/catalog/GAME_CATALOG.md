# Initial Game Catalog — v1.1

This is a proposed catalog and implementation order, not a statement that all listed games already exist. Only `published` game versions appear in `GET /games?playMode=...` and can be selected when creating a room. `coming_soon` entries may appear in a public library but cannot be selected.

## Mode groups

| `playMode` | UI label | Engine | Primary interaction |
|---|---|---|---|
| `head_to_head` | Đối kháng | MatchEngine | Players send actions; server validates and owns match state |
| `elimination` | Loại dần | EliminationEngine | Each participant solves an independent challenge; ranking selects qualifiers |
| `score_attack` | Thi đấu tính điểm | ScoreEngine | Each participant plays a timed attempt; rank by verified score |

## Proposed entries

| Game key | Display name | playMode | supportedFormats | Players per match/session | MVP priority |
|---|---|---|---|---:|---|
| `caro` | Cờ Caro 5 Ô | `head_to_head` | `one_vs_one` | 2 (bracket 4–16) | Published (v1.0.0) |
| `co-ca-ngua` | Cờ Cá Ngựa | `head_to_head` | `free_for_all` | 2–4 | Published (v1.0.0) |
| `uno` | Bài UNO Sắc Màu | `head_to_head` | `free_for_all` | 2–6 | Published (v1.0.0) |
| `exploding-kittens` | Mèo Nổ Đấu Trí | `head_to_head` | `free_for_all` | 2–5 | Published (v1.0.0) |
| `sliding-puzzle` | Xếp Hình Trượt Số | `elimination` | `solo` | 1–100 | Published (v1.0.0) |
| `pikachu-matching` | Nối Hình Pikachu | `elimination` | `solo` | 1–100 | Published (v1.0.0) |
| `flappy-bird` | Chim Bay Vượt Ống | `score_attack` | `solo` | 1–100 | Published (v1.0.0) |
| `block-blast` | Xếp Gạch Nổ (Block Blast) | `score_attack` | `solo` | 1–100 | Published (v1.0.0) |
| `chess` | Cờ vua | `head_to_head` | `one_vs_one` | 2 | Future (P2) |
| `xiangqi` | Cờ tướng | `head_to_head` | `one_vs_one` | 2 | Future (P2) |
| `monopoly` | Cờ tỷ phú | `head_to_head` | `free_for_all` | 2–6 | Future (P2) |
| `go` | Cờ vây | `head_to_head` | `one_vs_one` | 2 | Future (P2) |
| `hidden-chess` | Cờ úp | `head_to_head` | `one_vs_one` | 2 | Future (P2) |
| `battleship` | Bắn thuyền | `head_to_head` | `one_vs_one` | 2 | Future (P2) |
| `sudoku` | Sudoku | `elimination` | `solo` | 1 per session | Future (P2) |
| `escape-room` | Escape | `elimination` | `solo` | 1 per session | Future (P2) |
| `water-sort` | Water Sort | `elimination` | `solo` | 1 per session | Future (P2) |
| `minesweeper` | Minesweeper | `elimination` | `solo` | 1 per session | Future (P2) |

## Manifest examples

Caro (authoritative, turn-based):

```json
{
  "gameKey": "caro",
  "version": "1.0.0",
  "supportedPlayModes": ["head_to_head"],
  "supportedFormats": ["one_vs_one"],
  "minPlayers": 2,
  "maxPlayers": 2,
  "executionModel": "server_authoritative_turn_based",
  "validationStrategy": "server_authoritative"
}
```

Pikachu (completion challenge):

```json
{
  "gameKey": "pikachu-matching",
  "version": "1.0.0",
  "supportedPlayModes": ["elimination"],
  "supportedFormats": ["solo"],
  "minPlayers": 1,
  "maxPlayers": 100,
  "executionModel": "client_completion_verified",
  "validationStrategy": "seeded_action_replay"
}
```

Flappy Bird (timed score challenge):

```json
{
  "gameKey": "flappy-bird",
  "version": "0.1.0",
  "supportedPlayModes": ["score_attack"],
  "supportedFormats": ["solo"],
  "minPlayers": 1,
  "maxPlayers": 100,
  "executionModel": "client_timed_verified",
  "validationStrategy": "plausibility_checks"
}
```

The `maxPlayers: 100` values in the sample manifests are MVP planning values, not provider capacity promises. They must be configurable and benchmarked; a game should not be published at a higher participant count until the infrastructure and verification path have been tested.

## Rules for adding a game

1. Declare exactly which `playMode` values and `participantFormat` values the game supports.
2. Declare min/max player counts and match side constraints. FFA games may have more than two `match_sides`; the server enforces each game version's max side count.
3. Define a game-specific config schema and result/action schema.
4. For `head_to_head`, implement `createInitialState`, `validateAction`, viewer-filtered state and `getOutcome`.
5. For `elimination`, implement server challenge generation and a completion verifier.
6. For `score_attack`, implement timed attempt creation, score validation/telemetry and aggregation policy.
7. Add unit/contract/E2E tests and a benchmark profile before publishing.
8. Pin the immutable game version in each tournament stage.

**Naming note:** The request's “Water Soft” is interpreted as **Water Sort** (water-sorting puzzle).

## M12 — Built-in Catalog Additions & Rule Upgrades

- **`co-ca-ngua` (v1.0.0, upgraded):** Authentic 15×15 Vietnamese 4-color cross board (`red`, `blue`, `yellow`, `green`), 56 outer CCW cells, 4×6 numbered home ladders (`1..6`). Even 2-player rooms display all 4 colored stables and let players pick their color before rolling (`phase: 'choose_color'`). Enforces no-jumping blocking rule on the outer ring and home ladder, direct climb from entrance cell `55` into slot `d`, bonus turns on `1`/`6`/kick, and default 4 horses occupying slots `3..6` to win.
- **`draw-and-guess` (v1.0.0, upgraded):** 2–10 player turn-based drawing & guessing (`head_to_head` / `free_for_all`). Hosts can configure **1–5 rounds** (default `2`) and **60 / 80 / 100 seconds** per drawing turn (default `80s`). Players choose from three server-curated prompts. Easy (100 points) uses familiar shapes and objects. Medium (125 points) adds actions, roles and details. Hard (150 points) draws from familiar Vietnamese sayings, proverbs and folk verses with 70% probability and playful scenes with 30% probability. All options are drawn locally. Bot drawers use easy prompts with matching sketches. No live dictionary fetch or custom entry is allowed. All three options retire on a reroll or selection. The server accepts answers without accents or spaces. Hints preserve the original syllable lengths and spacing. Supports private close-guess notices (never leaked to public chat), capped progressive hints (max 2–3 letters), 7-second end-of-turn reveal showing the keyword and every player's earned points, and a public round-by-round `turnHistory` scoreboard visible to all players and spectators. Ephemeral canvas strokes relay in real time via Socket.IO RAM buffer (`match:draw:command` / `match:draw:sync`).
