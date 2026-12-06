'use client';

import { PLAY_MODE_CATALOG, type ParticipantFormat, type PlayMode } from '@thanhgaming/contracts';
import { Filter, Layers, ShieldCheck, Swords, Timer, Trophy } from 'lucide-react';
import { useState } from 'react';

const FORMAT_LABELS: Readonly<Record<ParticipantFormat, string>> = {
  solo: 'Solo (1 người / phiên)',
  one_vs_one: '1v1',
  two_vs_two: '2v2',
  free_for_all: 'Free-for-All (2–6 bên)',
  team_vs_team: 'Team vs Team',
};

function ModeIcon({ playMode }: { readonly playMode: PlayMode }) {
  switch (playMode) {
    case 'head_to_head':
      return <Swords className="h-5 w-5 text-indigo-400" />;
    case 'elimination':
      return <Filter className="h-5 w-5 text-emerald-400" />;
    case 'score_attack':
      return <Timer className="h-5 w-5 text-amber-400" />;
  }
}

export function ModeFirstExplorer() {
  const [selectedMode, setSelectedMode] = useState<PlayMode>('elimination');
  const currentDescriptor =
    PLAY_MODE_CATALOG.find((item) => item.playMode === selectedMode) ?? PLAY_MODE_CATALOG[0];

  if (!currentDescriptor) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
        Chưa có dữ liệu danh mục loại hình chơi.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Ba loại hình chơi cấp cao"
        className="grid gap-4 md:grid-cols-3"
      >
        {PLAY_MODE_CATALOG.map((mode) => {
          const isSelected = mode.playMode === currentDescriptor.playMode;
          return (
            <button
              key={mode.playMode}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedMode(mode.playMode)}
              className={`group flex flex-col justify-between rounded-2xl border p-5 text-left transition ${
                isSelected
                  ? 'border-indigo-400/70 bg-indigo-950/30 shadow-lg shadow-indigo-950/40'
                  : 'border-slate-800 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-900/80'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-base font-semibold text-white">
                    <ModeIcon playMode={mode.playMode} />
                    {mode.labelVi}
                  </span>
                  <code className="rounded-md bg-slate-800/90 px-2 py-0.5 text-xs text-slate-300">
                    {mode.playMode}
                  </code>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-300">{mode.summaryVi}</p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs text-slate-400">
                <span>Engine: {mode.engine}</span>
                <span className={isSelected ? 'font-medium text-indigo-300' : 'text-slate-500'}>
                  {isSelected ? 'Đang xem cấu trúc' : 'Chọn để xem game tương thích'}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
            <Layers className="h-3.5 w-3.5" />
            Kiến trúc xử lý cho {currentDescriptor.labelVi}
          </div>
          <h3 className="text-xl font-semibold text-white">
            {currentDescriptor.engine} ·{' '}
            <code className="text-sm font-normal text-indigo-300">
              {currentDescriptor.expectedStageType}
            </code>
          </h3>
          <p className="text-sm leading-relaxed text-slate-300">
            <strong className="text-slate-100">Kiểu kết quả:</strong>{' '}
            {currentDescriptor.resultModelVi}
          </p>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-emerald-300 uppercase">
              <ShieldCheck className="h-4 w-4" />
              Cơ chế xác minh Server-Authoritative
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              {currentDescriptor.verificationSummaryVi}
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
              Trục định dạng người tham gia (participantFormat)
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {currentDescriptor.typicalFormats.map((fmt) => (
                <span
                  key={fmt}
                  className="rounded-lg border border-slate-700/80 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-200"
                >
                  {FORMAT_LABELS[fmt]}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Trophy className="h-4 w-4 text-amber-400" />
              Danh mục game tương thích theo lộ trình ({currentDescriptor.roadmapGames.length})
            </h4>
            <span className="text-xs text-slate-400">
              Lọc theo <code>supportedPlayModes = [{currentDescriptor.playMode}]</code>
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {currentDescriptor.roadmapGames.map((game) => (
              <div
                key={game.gameKey}
                className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-white">{game.displayName}</p>
                    <code className="text-xs text-slate-400">{game.gameKey}</code>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                      game.priority === 'P0'
                        ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                        : game.priority === 'P1'
                          ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30'
                          : 'bg-slate-700/40 text-slate-300 ring-1 ring-slate-600/40'
                    }`}
                  >
                    {game.priority} · Sắp ra mắt (M4)
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {game.formats.map((format) => (
                    <span
                      key={format}
                      className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300"
                    >
                      {format}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <p className="mt-4 text-xs leading-relaxed text-slate-400">
            Lưu ý MVP: Một phòng và giải đấu chỉ cố định một <code>playMode</code> xuyên suốt các
            vòng. Luồng tạo phòng thật và tham gia bằng mã phòng sẽ mở ở{' '}
            <strong className="text-slate-200">Milestone M1 — Identity &amp; Room</strong>.
          </p>
        </div>
      </div>
    </div>
  );
}
