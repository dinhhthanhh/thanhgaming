'use client';

import type { ReadinessData } from '@thanhgaming/contracts';
import { Activity, AlertTriangle, CheckCircle2, Database, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fetchReadiness } from '@/lib/api-client';

interface ApiHealthPanelProps {
  readonly isSupabaseConfigured: boolean;
}

type ProbeState =
  | { readonly phase: 'loading' }
  | {
      readonly phase: 'ready';
      readonly data: ReadinessData;
      readonly requestId: string | null;
    }
  | {
      readonly phase: 'degraded';
      readonly message: string;
      readonly data?: ReadinessData | null;
    };

async function probeHealthEndpoint(signal?: AbortSignal): Promise<ProbeState> {
  try {
    const result = await fetchReadiness(signal);
    if (result.ok && result.data) {
      return {
        phase: 'ready',
        data: result.data,
        requestId: result.requestId,
      };
    }
    return {
      phase: 'degraded',
      message:
        result.data?.checks.database.reason ??
        `API phản hồi HTTP ${result.httpStatus} (chưa sẵn sàng).`,
      data: result.data,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      phase: 'degraded',
      message: 'Không kết nối được tới API. Hãy đảm bảo máy chủ API đang chạy.',
    };
  }
}

export function ApiHealthPanel({ isSupabaseConfigured }: ApiHealthPanelProps) {
  const [probe, setProbe] = useState<ProbeState>({ phase: 'loading' });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const activeControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    activeControllerRef.current = controller;
    void probeHealthEndpoint(controller.signal)
      .then((nextState) => {
        setProbe(nextState);
      })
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
    void probeHealthEndpoint(controller.signal)
      .then((nextState) => {
        setProbe(nextState);
      })
      .catch(() => undefined)
      .finally(() => {
        setIsRefreshing(false);
      });
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Activity className="h-5 w-5 text-indigo-400" />
          <div>
            <h3 className="text-base font-semibold text-white">Trạng thái kết nối Hệ thống</h3>
            <p className="text-xs text-slate-400">
              Endpoint: <code>/api/v1/health/ready</code> (Same-origin Proxy)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={isRefreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          Kiểm tra lại
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <p className="text-xs text-slate-400">API Readiness</p>
          <div className="mt-1.5 flex items-center gap-2">
            {probe.phase === 'loading' && (
              <span className="text-sm font-medium text-slate-300">Đang kiểm tra...</span>
            )}
            {probe.phase === 'ready' && (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-semibold text-emerald-300">Sẵn sàng (200 OK)</span>
              </>
            )}
            {probe.phase === 'degraded' && (
              <>
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                <span className="text-sm font-semibold text-amber-300">Chưa kết nối / Chờ DB</span>
              </>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <p className="text-xs text-slate-400">PostgreSQL (Prisma)</p>
          <div className="mt-1.5 flex items-center gap-2">
            <Database className="h-4 w-4 text-indigo-300" />
            {probe.phase === 'ready' ? (
              <span className="text-sm font-semibold text-emerald-300">
                Online ({probe.data.checks.database.latencyMs ?? 0} ms)
              </span>
            ) : (
              <span className="text-sm font-medium text-slate-300">
                {probe.phase === 'loading' ? 'Đang truy vấn...' : 'Chưa sẵn sàng'}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <p className="text-xs text-slate-400">Supabase Auth (Host)</p>
          <div className="mt-1.5 flex items-center gap-2">
            {isSupabaseConfigured ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-semibold text-emerald-300">
                  Đã cấu hình Public Key
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 text-slate-400" />
                <span className="text-sm font-medium text-slate-300">
                  Chờ cấu hình biến môi trường
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {probe.phase === 'degraded' && (
        <p role="status" className="mt-3 text-xs text-amber-300/90">
          Chi tiết: {probe.message}
        </p>
      )}

      {probe.phase === 'ready' && probe.requestId && (
        <p className="mt-3 text-[11px] text-slate-500">
          Request ID: <code>{probe.requestId}</code> · Server UTC:{' '}
          <code>{probe.data.serverNow}</code>
        </p>
      )}
    </div>
  );
}
