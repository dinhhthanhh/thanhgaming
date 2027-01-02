'use client';

import { PLAY_MODE_CATALOG, type PlayMode } from '@thanhgaming/contracts';
import { ArrowRight, Sparkles, Swords, Timer, Trophy } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PARTICIPANT_FORMAT_LABELS } from '@/lib/labels';

const MODE_ICONS: Readonly<Record<PlayMode, typeof Swords>> = {
  head_to_head: Swords,
  elimination: Timer,
  score_attack: Trophy,
};

export function ModeFirstExplorer() {
  const [selectedMode, setSelectedMode] = useState<PlayMode>('head_to_head');

  const activeDescriptor =
    PLAY_MODE_CATALOG.find((item) => item.playMode === selectedMode) ?? PLAY_MODE_CATALOG[0]!;

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Chọn kiểu thi đấu" className="grid gap-3 sm:grid-cols-3">
        {PLAY_MODE_CATALOG.map((item) => {
          const Icon = MODE_ICONS[item.playMode];
          const isSelected = item.playMode === activeDescriptor.playMode;
          return (
            <button
              key={item.playMode}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedMode(item.playMode)}
              className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition ${
                isSelected
                  ? 'border-indigo-400/80 bg-gradient-to-br from-indigo-500/20 to-slate-900 shadow-lg shadow-indigo-950/40'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
                  <Icon className="h-4 w-4 text-indigo-300" />
                  {item.labelVi}
                </span>
                {isSelected && (
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                    Đang xem
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-slate-300">{item.summaryVi}</p>
            </button>
          );
        })}
      </div>

      <div className="grid gap-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 lg:grid-cols-12">
        <div className="flex flex-col justify-between space-y-4 lg:col-span-7">
          <div className="space-y-3">
            <h3 className="text-lg font-bold text-white">Kết quả {activeDescriptor.labelVi}</h3>
            <p className="text-sm leading-relaxed text-slate-300">
              {activeDescriptor.resultModelVi}
            </p>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <Sparkles className="h-4 w-4" />
                Thi đấu công bằng &amp; minh bạch
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {activeDescriptor.verificationSummaryVi}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap gap-2">
              {activeDescriptor.typicalFormats
                .filter((fmt) =>
                  activeDescriptor.roadmapGames.some(
                    (g) => g.priority === 'P0' && g.formats.includes(fmt),
                  ),
                )
                .map((fmt) => (
                  <span
                    key={fmt}
                    className="rounded-lg border border-slate-700/80 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200"
                  >
                    {PARTICIPANT_FORMAT_LABELS[fmt]}
                  </span>
                ))}
            </div>

            <Link
              href={
                activeDescriptor.playMode === 'head_to_head'
                  ? '/rooms/new'
                  : `/rooms/new?mode=${activeDescriptor.playMode}`
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
            >
              Mở phòng {activeDescriptor.labelVi}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 lg:col-span-5">
          <p className="text-xs font-semibold text-slate-400">Các trò chơi nổi bật</p>
          <ul className="mt-3 space-y-2">
            {activeDescriptor.roadmapGames.map((game) => (
              <li
                key={game.gameKey}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-slate-900/80 px-3.5 py-2.5"
              >
                <span className="text-sm font-semibold text-white">{game.displayName}</span>
                {game.priority === 'P0' ? (
                  <Link
                    href={`/rooms/new?mode=${activeDescriptor.playMode}&game=${game.gameKey}`}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1 text-[11px] font-extrabold text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950"
                  >
                    Tạo phòng
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                ) : (
                  <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-400">
                    Sắp ra mắt
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
