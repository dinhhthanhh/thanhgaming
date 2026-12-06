'use client';

import { PLAY_MODE_CATALOG, type PlayMode } from '@thanhgaming/contracts';
import { ArrowRight, Layers, ShieldCheck, Swords, Timer, Trophy } from 'lucide-react';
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
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Chọn loại hình chơi để xem kiến trúc"
        className="grid gap-3 sm:grid-cols-3"
      >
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
                  ? 'border-indigo-400/80 bg-indigo-500/15 shadow-lg shadow-indigo-950/40'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                  <Icon className="h-4 w-4 text-indigo-300" />
                  {item.labelVi}
                </span>
                <code className="rounded bg-slate-950/80 px-2 py-0.5 text-[11px] text-indigo-300">
                  {item.playMode}
                </code>
              </div>
              <p className="text-xs leading-relaxed text-slate-300">{item.summaryVi}</p>
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-200">
              <Layers className="h-3.5 w-3.5" />
              Engine: {activeDescriptor.engine}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-200">
              stageType: {activeDescriptor.expectedStageType}
            </span>
          </div>

          <div>
            <h3 className="text-lg font-semibold text-white">
              Mô hình kết quả &amp; xác thực ({activeDescriptor.labelVi})
            </h3>
            <p className="mt-1 text-sm text-slate-300">{activeDescriptor.resultModelVi}</p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Cơ chế chống gian lận Server-Authoritative
            </div>
            <p className="mt-1.5 text-sm text-slate-200">
              {activeDescriptor.verificationSummaryVi}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Định dạng người tham gia (participantFormat)
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {activeDescriptor.typicalFormats.map((fmt) => (
                  <span
                    key={fmt}
                    className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-200"
                  >
                    {PARTICIPANT_FORMAT_LABELS[fmt]}
                  </span>
                ))}
              </div>
            </div>

            <Link
              href={`/rooms/new?mode=${activeDescriptor.playMode}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
            >
              Tạo phòng {activeDescriptor.labelVi}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-4 lg:col-span-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Danh mục game tương thích theo lộ trình
            </p>
            <ul className="mt-3 space-y-2.5">
              {activeDescriptor.roadmapGames.map((game) => (
                <li
                  key={game.gameKey}
                  className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-slate-900/80 px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-medium text-white">{game.displayName}</p>
                    <p className="text-[11px] text-slate-400">
                      Key: <code>{game.gameKey}</code>
                    </p>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-semibold ${
                      game.priority === 'P0'
                        ? 'bg-amber-500/20 text-amber-300'
                        : game.priority === 'P1'
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-slate-700/60 text-slate-300'
                    }`}
                  >
                    {game.priority}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <p className="mt-4 text-[11px] leading-relaxed text-slate-400">
            * Một phòng trong MVP khóa cố định một <code>playMode</code> ngay khi khởi tạo để bảo
            đảm tương thích xuyên suốt các vòng đấu.
          </p>
        </div>
      </div>
    </div>
  );
}
