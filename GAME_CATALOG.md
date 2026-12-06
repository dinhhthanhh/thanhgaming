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
| `caro` | Cờ caro | `head_to_head` | `one_vs_one` | 2 | P0 — first match engine game |
| `chess` | Cờ vua | `head_to_head` | `one_vs_one` | 2 | P1/P2 |
| `xiangqi` | Cờ tướng | `head_to_head` | `one_vs_one` | 2 | P2 |
| `uno` | UNO | `head_to_head` | `free_for_all` | 2–4 | P2 |
| `ludo` | Cờ cá ngựa | `head_to_head` | `free_for_all` | 2–4 | P2 |
| `monopoly` | Cờ tỷ phú | `head_to_head` | `free_for_all` | 2–6 | P2 |
| `go` | Cờ vây | `head_to_head` | `one_vs_one` | 2 | P2 |
| `hidden-chess` | Cờ úp | `head_to_head` | `one_vs_one` | 2 | P2 |
| `battleship` | Bắn thuyền | `head_to_head` | `one_vs_one` | 2 | P1/P2 |
| `sliding-puzzle` | Ghép hình / Xếp hình | `elimination` | `solo` | 1 per session | P0 |
| `pikachu-matching` | Pikachu | `elimination` | `solo` | 1 per session | P0/P1 |
| `sudoku` | Sudoku | `elimination` | `solo` | 1 per session | P1 |
| `escape-room` | Escape | `elimination` | `solo` | 1 per session | P2 |
| `water-sort` | Water Sort | `elimination` | `solo` | 1 per session | P1 |
| `minesweeper` | Minesweeper | `elimination` | `solo` | 1 per session | P1 |
| `flappy-bird` | Flappy Bird | `score_attack` | `solo` | 1 per session | P0 prototype |
| `block-blast` | Block Blast | `score_attack` | `solo` | 1 per session | P1 |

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
