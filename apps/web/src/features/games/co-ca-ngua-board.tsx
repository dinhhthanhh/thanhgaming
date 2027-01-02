'use client';

import {
  CO_CA_NGUA_COLORS,
  CO_CA_NGUA_COLOR_LABELS_VI,
  CO_CA_NGUA_COLOR_OFFSETS,
  CO_CA_NGUA_HOME_COORDS,
  CO_CA_NGUA_RING_COORDS,
  type CoCaNguaColor,
  type CoCaNguaPlayerBoard,
  type CoCaNguaPublicState,
  HOME_START_PROGRESS,
  type MatchView,
  toRingIndex,
} from '@thanhgaming/contracts';
import {
  Dice1,
  Dice2,
  Dice3,
  Dice4,
  Dice5,
  Dice6,
  Star,
  Dices,
  Eye,
  Loader2,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { TurnCountdownPill } from '@/features/games/turn-countdown-pill';
import { dispatchMatchAction } from '@/lib/match-action';
import { playDiceSound, playMoveSound } from '@/lib/sound-effects';

interface CoCaNguaBoardProps {
  readonly match: MatchView;
  readonly viewerId: string | null;
  readonly socket: Socket | null;
  readonly onMatchUpdated: (updated: MatchView) => void;
  readonly onRequestResync?: () => void;
}

interface ColorTheme {
  readonly name: string;
  readonly stableBg: string;
  readonly stableBorder: string;
  readonly badgeBg: string;
  readonly badgeText: string;
  readonly cellTint: string;
  readonly gateBg: string;
  readonly homeBg: string;
  readonly horseChip: string;
  readonly ringBorder: string;
  readonly dotBg: string;
  readonly cornerPos: { readonly rowStart: number; readonly colStart: number };
}

const COLOR_THEMES: Readonly<Record<CoCaNguaColor, ColorTheme>> = {
  red: {
    name: 'Chuồng Đỏ',
    stableBg: 'bg-rose-950/55',
    stableBorder: 'border-rose-500/60',
    badgeBg: 'bg-rose-500/20',
    badgeText: 'text-rose-200',
    cellTint: 'bg-rose-500/20 border-rose-500/40',
    gateBg: 'bg-rose-500/45 border-rose-300/80',
    homeBg: 'bg-rose-500/35 border-rose-400/70 text-rose-100',
    horseChip: 'bg-rose-500 text-white border-rose-200',
    ringBorder: 'border-rose-400',
    dotBg: 'bg-rose-500',
    cornerPos: { rowStart: 1, colStart: 1 },
  },
  green: {
    name: 'Chuồng Xanh Lá',
    stableBg: 'bg-emerald-950/55',
    stableBorder: 'border-emerald-500/60',
    badgeBg: 'bg-emerald-500/20',
    badgeText: 'text-emerald-200',
    cellTint: 'bg-emerald-500/20 border-emerald-500/40',
    gateBg: 'bg-emerald-500/45 border-emerald-300/80',
    homeBg: 'bg-emerald-500/35 border-emerald-400/70 text-emerald-100',
    horseChip: 'bg-emerald-500 text-slate-950 border-emerald-200',
    ringBorder: 'border-emerald-400',
    dotBg: 'bg-emerald-500',
    cornerPos: { rowStart: 1, colStart: 10 },
  },
  blue: {
    name: 'Chuồng Xanh Dương',
    stableBg: 'bg-sky-950/55',
    stableBorder: 'border-sky-500/60',
    badgeBg: 'bg-sky-500/20',
    badgeText: 'text-sky-200',
    cellTint: 'bg-sky-500/20 border-sky-500/40',
    gateBg: 'bg-sky-500/45 border-sky-300/80',
    homeBg: 'bg-sky-500/35 border-sky-400/70 text-sky-100',
    horseChip: 'bg-sky-500 text-slate-950 border-sky-200',
    ringBorder: 'border-sky-400',
    dotBg: 'bg-sky-500',
    cornerPos: { rowStart: 10, colStart: 1 },
  },
  yellow: {
    name: 'Chuồng Vàng',
    stableBg: 'bg-amber-950/55',
    stableBorder: 'border-amber-500/60',
    badgeBg: 'bg-amber-500/20',
    badgeText: 'text-amber-200',
    cellTint: 'bg-amber-500/20 border-amber-500/40',
    gateBg: 'bg-amber-500/45 border-amber-300/80',
    homeBg: 'bg-amber-500/35 border-amber-300/70 text-amber-100',
    horseChip: 'bg-amber-400 text-slate-950 border-amber-100',
    ringBorder: 'border-amber-400',
    dotBg: 'bg-amber-400',
    cornerPos: { rowStart: 10, colStart: 10 },
  },
};

const diceFaces = [Dices, Dice1, Dice2, Dice3, Dice4, Dice5, Dice6];

const SPAWN_COLOR_BY_RING = new Map<number, CoCaNguaColor>();
const ENTRANCE_COLOR_BY_RING = new Map<number, CoCaNguaColor>();
for (const color of CO_CA_NGUA_COLORS) {
  const off = CO_CA_NGUA_COLOR_OFFSETS[color];
  SPAWN_COLOR_BY_RING.set(off, color);
  ENTRANCE_COLOR_BY_RING.set((off + 55) % 56, color);
}

const HOME_CELL_BY_COORD = new Map<
  string,
  { readonly color: CoCaNguaColor; readonly step: number }
>();
for (const color of CO_CA_NGUA_COLORS) {
  CO_CA_NGUA_HOME_COORDS[color].forEach(([r, c], idx) => {
    HOME_CELL_BY_COORD.set(`${r}:${c}`, { color, step: idx + 1 });
  });
}

const FALLBACK_COLORS: readonly CoCaNguaColor[] = ['red', 'blue', 'yellow', 'green'];

export const CoCaNguaBoard = memo(function CoCaNguaBoard({
  match,
  viewerId,
  socket,
  onMatchUpdated,
  onRequestResync,
}: CoCaNguaBoardProps) {
  const [isSending, setIsSending] = useState(false);
  const [isRollingDice, setIsRollingDice] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const state = match.publicState as CoCaNguaPublicState | null;
  const mySide = viewerId ? (match.sides.find((s) => s.playerId === viewerId) ?? null) : null;
  const isMyTurn = Boolean(
    state &&
    match.status === 'in_progress' &&
    mySide !== null &&
    state.activeSide === mySide.sideNo,
  );

  const { horsesByCoord, playerByColor } = useMemo(() => {
    const byCoord = new Map<
      string,
      {
        readonly sideNo: number;
        readonly color: CoCaNguaColor;
        readonly tokenIndex: number;
        readonly clickable: boolean;
      }[]
    >();
    const pByColor = new Map<CoCaNguaColor, CoCaNguaPlayerBoard>();
    if (!state) {
      return { horsesByCoord: byCoord, playerByColor: pByColor };
    }

    for (const p of state.players) {
      if (!p.color) continue;
      pByColor.set(p.color, p);
      const color = p.color;
      p.horses.forEach((prog, tokenIdx) => {
        const clickable =
          isMyTurn &&
          state.phase === 'need_move' &&
          mySide?.sideNo === p.sideNo &&
          state.validTokens.includes(tokenIdx);

        if (prog >= HOME_START_PROGRESS) {
          const slotIdx = prog - HOME_START_PROGRESS;
          const coord = CO_CA_NGUA_HOME_COORDS[color][slotIdx];
          if (coord) {
            const key = `${coord[0]}:${coord[1]}`;
            const list = byCoord.get(key) ?? [];
            list.push({ sideNo: p.sideNo, color, tokenIndex: tokenIdx, clickable });
            byCoord.set(key, list);
          }
          return;
        }
        const ringIdx = toRingIndex(p.startOffset, prog);
        if (ringIdx !== null) {
          const coord = CO_CA_NGUA_RING_COORDS[ringIdx];
          if (coord) {
            const key = `${coord[0]}:${coord[1]}`;
            const list = byCoord.get(key) ?? [];
            list.push({ sideNo: p.sideNo, color, tokenIndex: tokenIdx, clickable });
            byCoord.set(key, list);
          }
        }
      });
    }

    return { horsesByCoord: byCoord, playerByColor: pByColor };
  }, [isMyTurn, mySide?.sideNo, state]);

  if (!state) return null;

  const DiceFace = diceFaces[state.lastDice ?? 0] ?? Dices;
  const activeSideInfo = match.sides.find((s) => s.sideNo === state.activeSide);
  const winnerSideInfo = match.winnerSideNo
    ? match.sides.find((s) => s.sideNo === match.winnerSideNo)
    : null;

  const dispatchAction = async (action: Record<string, unknown>) => {
    if (!isMyTurn || isSending) return;
    setActionError(null);
    setIsSending(true);
    if (action['type'] === 'roll_dice') {
      setIsRollingDice(true);
      playDiceSound();
    } else {
      playMoveSound();
    }

    try {
      const updated = await dispatchMatchAction({
        matchId: match.matchId,
        expectedStateVersion: match.stateVersion,
        action,
        socket,
        onRequestResync,
      });
      onMatchUpdated(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Chưa gửi được nước đi, bạn thử lại nhé.',
      );
    } finally {
      setIsRollingDice(false);
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-2 rounded-2xl bg-slate-950/85 p-1 sm:p-4">
      {/* Banner chọn màu chuồng xuất ngựa (luôn mở đủ 4 màu kể cả bàn 2 người) */}
      {state.phase === 'choose_color' && match.status === 'in_progress' && (
        <div className="space-y-2.5 rounded-2xl border border-indigo-400/50 bg-indigo-500/15 p-2 text-center">
          <p className="text-sm font-extrabold text-white">
            {isMyTurn
              ? 'Chọn màu cho đội ngựa của bạn'
              : `Đang chờ ${activeSideInfo?.displayName ?? `Người chơi ${state.activeSide}`} chọn chuồng màu...`}
          </p>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {CO_CA_NGUA_COLORS.map((color) => {
              const taken = !state.availableColors.includes(color);
              const theme = COLOR_THEMES[color];
              return (
                <button
                  key={color}
                  type="button"
                  disabled={taken || !isMyTurn || isSending}
                  onClick={() => void dispatchAction({ type: 'choose_color', color })}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2 min-h-10 text-xs font-extrabold transition ${
                    taken
                      ? 'cursor-not-allowed border-slate-800 bg-slate-900/50 text-slate-500 line-through'
                      : `${theme.stableBorder} ${theme.badgeBg} ${theme.badgeText} hover:scale-105`
                  } disabled:opacity-60`}
                >
                  <span className={`h-3 w-3 rounded-full ${theme.dotBg}`} />
                  {CO_CA_NGUA_COLOR_LABELS_VI[color]}
                  {taken ? ' (Đã chọn)' : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Bảng thông tin các người chơi */}
      <div className="grid grid-cols-2 gap-1 sm:gap-2.5">
        {state.players.map((pBoard, idx) => {
          const sideMeta = match.sides.find((s) => s.sideNo === pBoard.sideNo);
          const colorKey: CoCaNguaColor = pBoard.color ?? FALLBACK_COLORS[idx % 4]!;
          const theme = COLOR_THEMES[colorKey];
          const isTurn = match.status === 'in_progress' && state.activeSide === pBoard.sideNo;
          const isSelf = mySide?.sideNo === pBoard.sideNo;
          const homeCount = pBoard.horses.filter((h) => h >= state.minWinningHomeProgress).length;

          return (
            <div
              key={pBoard.sideNo}
              className={`rounded-xl border p-1.5 sm:p-3 transition ${
                isTurn
                  ? `${theme.ringBorder} bg-slate-900 shadow-sm`
                  : 'border-slate-800 bg-slate-900/50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${
                      pBoard.color
                        ? `${theme.badgeBg} ${theme.badgeText}`
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {pBoard.color ? CO_CA_NGUA_COLOR_LABELS_VI[pBoard.color] : 'Chưa chọn'}
                  </span>
                  <span className="text-xs font-bold text-white sm:text-sm">
                    {sideMeta?.displayName ?? `Người chơi ${pBoard.sideNo}`}
                    {sideMeta?.isBot ? ' · Máy' : ''}
                  </span>
                  {isSelf && (
                    <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-bold text-indigo-300">
                      Bạn
                    </span>
                  )}
                  {isTurn && (
                    <TurnCountdownPill
                      deadlineAt={match.turnDeadlineAt}
                      className="shrink-0 whitespace-nowrap font-mono text-[11px] font-bold text-amber-300"
                    />
                  )}
                </div>
                <span className="shrink-0 whitespace-nowrap text-xs font-bold text-amber-300">
                  Về đích {homeCount}/{state.horsesPerPlayer}
                </span>
              </div>

              {pBoard.color && isSelf && state.phase === 'need_move' && isMyTurn && (
                <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
                  {pBoard.horses.map((prog, tokenIdx) => {
                    const canMoveThis =
                      isMyTurn &&
                      state.phase === 'need_move' &&
                      isSelf &&
                      state.validTokens.includes(tokenIdx);

                    const statusText =
                      prog === -1
                        ? 'Trong chuồng'
                        : prog >= HOME_START_PROGRESS
                          ? `Ô đích #${prog - HOME_START_PROGRESS + 1}`
                          : prog === 55
                            ? 'Cửa chuồng đích!'
                            : `Ô +${prog}`;

                    return (
                      <button
                        key={tokenIdx}
                        type="button"
                        disabled={!canMoveThis || isSending}
                        onClick={() =>
                          void dispatchAction({ type: 'move_token', tokenIndex: tokenIdx })
                        }
                        className={`inline-flex flex-col items-center justify-center min-h-11 rounded-lg border p-0.5 text-[11px] font-bold transition ${
                          canMoveThis
                            ? 'animate-pulse border-emerald-300 bg-emerald-500 text-slate-950 shadow hover:bg-emerald-400'
                            : prog >= state.minWinningHomeProgress
                              ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                              : prog >= HOME_START_PROGRESS
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                                : 'border-slate-700/80 bg-slate-950 text-slate-300'
                        } disabled:cursor-default`}
                      >
                        <span>Ngựa {tokenIdx + 1}</span>
                        <span className="hidden sm:inline opacity-85">{statusText}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Khu vực Xúc xắc & Thông báo lượt */}
      {(state.phase !== 'choose_color' || match.status === 'completed') && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-500/30 bg-indigo-950/30 px-3 py-2">
          <div className="flex min-w-36 flex-1 items-center gap-2">
            <div
              className={`flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-4xl leading-none text-white transition ${
                isRollingDice ? 'animate-spin' : ''
              }`}
            >
              <DiceFace
                aria-label={state.lastDice ? `Xúc xắc ${state.lastDice}` : 'Xúc xắc'}
                className="size-7 text-amber-300"
              />
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-indigo-200">{state.lastEventText}</p>
              <p className="text-[11px] text-slate-400">
                {match.status === 'completed'
                  ? 'Ván đấu đã kết thúc'
                  : `Lượt ${state.turnCount + 1} · Ra 1 hoặc 6 để xuất ngựa`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {match.status === 'completed' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-4 py-2 text-xs font-extrabold text-amber-200">
                <Trophy className="h-4 w-4 text-amber-400" />
                Chiến thắng: {winnerSideInfo?.displayName}!
              </span>
            ) : state.phase === 'choose_color' ? null : isMyTurn && state.phase === 'need_roll' ? (
              <button
                type="button"
                disabled={isSending}
                onClick={() => void dispatchAction({ type: 'roll_dice' })}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Dices className="h-4 w-4" />
                )}
                Tung xúc xắc
              </button>
            ) : isMyTurn && state.phase === 'need_move' ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200">
                <Sparkles className="h-3.5 w-3.5" />
                Chọn ngựa đang sáng
              </span>
            ) : mySide ? (
              <span className="text-xs font-semibold text-slate-400">
                Đang chờ {activeSideInfo?.displayName ?? 'đối thủ'}...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-3 py-1 text-xs text-indigo-200">
                <Eye className="h-3.5 w-3.5" />
                Đang xem
              </span>
            )}
          </div>
        </div>
      )}

      {actionError && (
        <p className="text-center text-xs font-medium text-rose-300">{actionError}</p>
      )}

      {/* Bàn cờ chữ thập 15×15 chuẩn Việt Nam với đủ 4 chuồng xuất ngựa & 4 cầu thang đích 1→6 */}
      <div className="mx-auto w-full max-w-[500px] pb-1 sm:max-w-[clamp(350px,calc(100svh-440px),500px)]">
        <div
          className="relative mx-auto grid aspect-square w-full gap-px sm:gap-[2px] rounded-2xl border border-slate-700 bg-slate-900 p-1.5"
          style={{
            gridTemplateColumns: 'repeat(15, minmax(0, 1fr))',
            gridTemplateRows: 'repeat(15, minmax(0, 1fr))',
          }}
        >
          {/* 4 Chuồng góc 6×6 */}
          {CO_CA_NGUA_COLORS.map((color) => {
            const theme = COLOR_THEMES[color];
            const occupant = playerByColor.get(color) ?? null;
            const sideMeta = occupant
              ? match.sides.find((s) => s.sideNo === occupant.sideNo)
              : null;
            const canPickThisStable =
              state.phase === 'choose_color' &&
              isMyTurn &&
              state.availableColors.includes(color) &&
              !isSending;
            const stableHorses = occupant
              ? occupant.horses
                  .map((prog, tokenIdx) => ({ prog, tokenIdx }))
                  .filter((h) => h.prog === -1)
              : [];

            return (
              <div
                key={`stable-${color}`}
                style={{
                  gridRow: `${theme.cornerPos.rowStart} / span 6`,
                  gridColumn: `${theme.cornerPos.colStart} / span 6`,
                }}
                onClick={() => {
                  if (canPickThisStable) {
                    void dispatchAction({ type: 'choose_color', color });
                  }
                }}
                className={`flex flex-col items-center justify-between rounded-xl border-2 p-1.5 sm:p-2 ${theme.stableBg} ${theme.stableBorder} ${
                  canPickThisStable
                    ? 'cursor-pointer ring-2 ring-white/60 transition hover:brightness-125'
                    : ''
                }`}
              >
                <div className="w-full truncate text-center text-[9px] font-extrabold text-white sm:text-[11px]">
                  {sideMeta ? (
                    <>
                      {sideMeta.displayName}
                      {sideMeta.isBot ? ' · Máy' : ''}
                    </>
                  ) : canPickThisStable ? (
                    <span className="underline">Chọn {CO_CA_NGUA_COLOR_LABELS_VI[color]}!</span>
                  ) : (
                    <span className="opacity-70">{theme.name}</span>
                  )}
                </div>

                {occupant ? (
                  <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                    {Array.from({ length: state.horsesPerPlayer }, (_, slotIdx) => {
                      const horse = stableHorses[slotIdx];
                      if (!horse) {
                        return (
                          <span
                            key={slotIdx}
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-white/25 bg-slate-950/35 sm:h-8 sm:w-8"
                          />
                        );
                      }
                      const clickable =
                        isMyTurn &&
                        state.phase === 'need_move' &&
                        mySide?.sideNo === occupant.sideNo &&
                        state.validTokens.includes(horse.tokenIdx);
                      return (
                        <button
                          key={slotIdx}
                          type="button"
                          disabled={!clickable || isSending}
                          onClick={() =>
                            void dispatchAction({ type: 'move_token', tokenIndex: horse.tokenIdx })
                          }
                          aria-label={`Xuất ngựa ${horse.tokenIdx + 1} chuồng ${CO_CA_NGUA_COLOR_LABELS_VI[color]}`}
                          className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-extrabold shadow sm:h-8 sm:w-8 sm:text-xs ${
                            theme.horseChip
                          } ${clickable ? 'animate-pulse ring-2 ring-white' : ''} disabled:cursor-default`}
                        >
                          {horse.tokenIdx + 1}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 opacity-35 sm:gap-2">
                    {[0, 1, 2, 3].map((i) => (
                      <span
                        key={i}
                        className="h-5 w-5 rounded-full border border-dashed border-white/40 sm:h-7 sm:w-7"
                      />
                    ))}
                  </div>
                )}

                <span className="text-[8px] font-bold uppercase tracking-wider text-white/65 sm:text-[9px]">
                  {occupant ? 'Chuồng xuất phát' : 'Chuồng trống'}
                </span>
              </div>
            );
          })}

          {/* Ô trung tâm (7,7) */}
          <div
            style={{ gridRow: '8 / span 1', gridColumn: '8 / span 1' }}
            className="flex items-center justify-center rounded-md border border-amber-400/60 bg-amber-500/25 text-xs sm:text-sm"
            title="Đích trung tâm"
          >
            <Trophy className="size-[80%] text-amber-300" />
          </div>

          {/* 56 ô đường đua vòng ngoài */}
          {CO_CA_NGUA_RING_COORDS.map(([r, c], ringIdx) => {
            const key = `${r}:${c}`;
            const spawnColor = SPAWN_COLOR_BY_RING.get(ringIdx);
            const entranceColor = ENTRANCE_COLOR_BY_RING.get(ringIdx);
            const horses = horsesByCoord.get(key) ?? [];
            const bgClass = spawnColor
              ? COLOR_THEMES[spawnColor].gateBg
              : entranceColor
                ? COLOR_THEMES[entranceColor].cellTint
                : 'border-slate-700/80 bg-slate-950/85';

            return (
              <div
                key={`ring-${ringIdx}`}
                style={{ gridRow: r + 1, gridColumn: c + 1 }}
                className={`relative flex items-center justify-center rounded-[4px] border ${bgClass}`}
                title={
                  spawnColor
                    ? `Ô xuất quân ${CO_CA_NGUA_COLOR_LABELS_VI[spawnColor]}`
                    : entranceColor
                      ? `Cửa vào chuồng đích ${CO_CA_NGUA_COLOR_LABELS_VI[entranceColor]}`
                      : undefined
                }
              >
                {horses.length > 0 ? (
                  horses.map((h) => (
                    <button
                      key={`${h.sideNo}-${h.tokenIndex}`}
                      type="button"
                      disabled={!h.clickable || isSending}
                      onClick={() =>
                        void dispatchAction({ type: 'move_token', tokenIndex: h.tokenIndex })
                      }
                      aria-label={`Ngựa ${h.tokenIndex + 1} màu ${CO_CA_NGUA_COLOR_LABELS_VI[h.color]}`}
                      className={`flex h-full w-full items-center justify-center rounded-full border text-[9px] font-black shadow sm:text-[11px] ${
                        COLOR_THEMES[h.color].horseChip
                      } ${h.clickable ? 'animate-pulse ring-2 ring-white' : ''} disabled:cursor-default`}
                    >
                      {h.tokenIndex + 1}
                    </button>
                  ))
                ) : spawnColor ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-white/80" />
                ) : entranceColor ? (
                  <Star className="size-2.5 text-amber-200" />
                ) : null}
              </div>
            );
          })}

          {/* 4×6 ô cầu thang Chuồng Đích (đánh số 1→6) */}
          {CO_CA_NGUA_COLORS.map((color) =>
            CO_CA_NGUA_HOME_COORDS[color].map(([r, c], idx) => {
              const step = idx + 1;
              const key = `${r}:${c}`;
              const horses = horsesByCoord.get(key) ?? [];
              const theme = COLOR_THEMES[color];
              const isWinSlot = HOME_START_PROGRESS + idx >= state.minWinningHomeProgress;

              return (
                <div
                  key={`home-${color}-${step}`}
                  style={{ gridRow: r + 1, gridColumn: c + 1 }}
                  className={`relative flex items-center justify-center rounded-[4px] border text-[9px] font-extrabold sm:text-[10px] ${
                    theme.homeBg
                  } ${isWinSlot ? 'ring-1 ring-amber-300/70' : ''}`}
                >
                  {horses.length > 0 ? (
                    horses.map((h) => (
                      <button
                        key={`${h.sideNo}-${h.tokenIndex}`}
                        type="button"
                        disabled={!h.clickable || isSending}
                        onClick={() =>
                          void dispatchAction({ type: 'move_token', tokenIndex: h.tokenIndex })
                        }
                        aria-label={`Ngựa ${h.tokenIndex + 1} ở ô đích ${step}`}
                        className={`flex h-full w-full items-center justify-center rounded-full border text-[9px] font-black shadow sm:text-[11px] ${
                          theme.horseChip
                        } ${h.clickable ? 'animate-pulse ring-2 ring-white' : ''} disabled:cursor-default`}
                      >
                        {h.tokenIndex + 1}
                      </button>
                    ))
                  ) : (
                    <span className="opacity-85">{step}</span>
                  )}
                </div>
              );
            }),
          )}
        </div>
      </div>

      {/* Chú thích ngắn gọn */}
      <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1">
          <Star className="size-3 text-amber-200" /> Cửa về đích
        </span>
        <span>
          Xếp đủ {state.horsesPerPlayer} ngựa ở ô đích{' '}
          <strong className="text-amber-300">
            {state.minWinningHomeProgress - HOME_START_PROGRESS + 1}→6
          </strong>{' '}
          để thắng!
        </span>
      </div>
    </div>
  );
});
