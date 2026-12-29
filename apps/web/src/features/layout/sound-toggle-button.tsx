'use client';

import { Volume2, VolumeX } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { isSoundMuted, setSoundMuted, subscribeSoundMute } from '@/lib/sound-effects';

export function SoundToggleButton() {
  const muted = useSyncExternalStore(
    subscribeSoundMute,
    () => isSoundMuted(),
    () => false,
  );

  return (
    <button
      type="button"
      onClick={() => setSoundMuted(!muted)}
      title={muted ? 'Bật âm thanh trò chơi' : 'Tắt âm thanh trò chơi'}
      aria-label={muted ? 'Bật âm thanh trò chơi' : 'Tắt âm thanh trò chơi'}
      className={`inline-flex items-center justify-center rounded-xl border p-2 transition ${
        muted
          ? 'border-slate-800 bg-slate-900/60 text-slate-500 hover:text-slate-300'
          : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400/50 hover:bg-indigo-500/20'
      }`}
    >
      {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
    </button>
  );
}
