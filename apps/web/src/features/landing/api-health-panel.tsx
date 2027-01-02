'use client';

import { AlertTriangle, CheckCircle2, RefreshCw, Wifi } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fetchReadiness } from '@/lib/api-client';

interface ApiHealthPanelProps {
  readonly isSupabaseConfigured: boolean;
}

type ProbePhase = 'loading' | 'ready' | 'degraded';

async function probeServerStatus(signal?: AbortSignal): Promise<ProbePhase> {
  try {
    const result = await fetchReadiness(signal);
    return result.ok ? 'ready' : 'degraded';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return 'degraded';
  }
}

export function ApiHealthPanel({ isSupabaseConfigured }: ApiHealthPanelProps) {
  const [phase, setPhase] = useState<ProbePhase>('loading');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const activeControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    activeControllerRef.current = controller;
    void probeServerStatus(controller.signal)
      .then((next) => setPhase(next))
      .catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, []);

  const handleManualRefresh = () => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    setIsRefreshing(true);
    void probeServerStatus(controller.signal)
      .then((next) => setPhase(next))
      .catch(() => undefined)
      .finally(() => setIsRefreshing(false));
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/50 px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center gap-4">
        <span className="inline-flex items-center gap-2 font-medium text-slate-300">
          <Wifi className="h-3.5 w-3.5 text-indigo-400" />
          Máy chủ Đấu trường:
          {phase === 'loading' && <span className="text-slate-400">Đang kiểm tra...</span>}
          {phase === 'ready' && (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Đang hoạt động
            </span>
          )}
          {phase === 'degraded' && (
            <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              Chưa kết nối được
            </span>
          )}
        </span>

        {isSupabaseConfigured && phase === 'ready' && (
          <span className="hidden text-slate-400 sm:inline">· Lưu lịch sử tài khoản: Sẵn sàng</span>
        )}
      </div>

      <button
        type="button"
        onClick={handleManualRefresh}
        disabled={isRefreshing}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-300 transition hover:border-slate-700 hover:text-white disabled:opacity-50"
      >
        <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
        Làm mới
      </button>
    </div>
  );
}
