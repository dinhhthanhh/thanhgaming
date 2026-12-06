'use client';

import {
  LivenessResponseSchema,
  ReadinessResponseSchema,
  type LivenessData,
  type ReadinessData,
} from '@thanhgaming/contracts';
import { Activity, CheckCircle2, Database, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

interface ApiHealthPanelProps {
  readonly apiBaseUrl: string;
  readonly isSupabaseConfigured: boolean;
}

type ProbeState =
  | { readonly status: 'loading' }
  | {
      readonly status: 'online';
      readonly live: LivenessData;
      readonly ready: ReadinessData;
      readonly checkedAt: string;
    }
  | {
      readonly status: 'error';
      readonly message: string;
      readonly checkedAt: string;
    };

async function fetchApiHealthState(apiBaseUrl: string): Promise<ProbeState> {
  try {
    const [liveRes, readyRes] = await Promise.all([
      fetch(`${apiBaseUrl}/health/live`, {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      }),
      fetch(`${apiBaseUrl}/health/ready`, {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      }),
    ]);

    const [liveJson, readyJson] = await Promise.all([liveRes.json(), readyRes.json()]);
    const parsedLive = LivenessResponseSchema.safeParse(liveJson);
    const parsedReady = ReadinessResponseSchema.safeParse(readyJson);

    if (!parsedLive.success || !parsedReady.success) {
      return {
        status: 'error',
        message: 'Phản hồi từ API không khớp hợp đồng @thanhgaming/contracts.',
        checkedAt: new Date().toLocaleTimeString('vi-VN'),
      };
    }

    return {
      status: 'online',
      live: parsedLive.data.data,
      ready: parsedReady.data.data,
      checkedAt: new Date().toLocaleTimeString('vi-VN'),
    };
  } catch {
    return {
      status: 'error',
      message: `Chưa kết nối được tới NestJS API (${apiBaseUrl}). Hãy chạy "pnpm dev:api" để bật máy chủ backend.`,
      checkedAt: new Date().toLocaleTimeString('vi-VN'),
    };
  }
}

export function ApiHealthPanel({ apiBaseUrl, isSupabaseConfigured }: ApiHealthPanelProps) {
  const [probe, setProbe] = useState<ProbeState>({ status: 'loading' });
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void fetchApiHealthState(apiBaseUrl).then((nextState) => {
      if (!cancelled) {
        setProbe(nextState);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl]);

  const handleManualRefresh = useCallback(async () => {
    setIsRefreshing(true);
    const nextState = await fetchApiHealthState(apiBaseUrl);
    setProbe(nextState);
    setIsRefreshing(false);
  }, [apiBaseUrl]);

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Activity className="h-4 w-4 text-indigo-400" />
            Trạng thái kết nối hệ thống (Live Probe)
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Kiểm tra trực tiếp endpoint <code>{apiBaseUrl}/health/live</code> và{' '}
            <code>/health/ready</code>
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleManualRefresh()}
          disabled={isRefreshing}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isRefreshing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {isRefreshing ? 'Đang kiểm tra...' : 'Kiểm tra lại kết nối'}
        </button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-3">
        {probe.status === 'loading' && (
          <div className="col-span-full flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Đang truy vấn trạng thái từ NestJS API...
          </div>
        )}

        {probe.status === 'error' && (
          <div className="col-span-full rounded-xl border border-amber-500/30 bg-amber-950/20 p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-amber-300">
              <XCircle className="h-4 w-4 shrink-0" />
              Backend chưa phản hồi (lúc {probe.checkedAt})
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{probe.message}</p>
          </div>
        )}

        {probe.status === 'online' && (
          <>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">API Liveness</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              </div>
              <p className="mt-2 text-sm font-semibold text-emerald-300">
                Hoạt động ({probe.live.environment})
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Uptime: {probe.live.uptimeSeconds}s · Lúc {probe.checkedAt}
              </p>
            </div>

            <div
              className={`rounded-xl border p-4 ${
                probe.ready.checks.database.status === 'up'
                  ? 'border-emerald-500/30 bg-emerald-950/15'
                  : 'border-amber-500/30 bg-amber-950/15'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">PostgreSQL / Prisma</span>
                <Database
                  className={`h-4 w-4 ${
                    probe.ready.checks.database.status === 'up'
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                />
              </div>
              <p
                className={`mt-2 text-sm font-semibold ${
                  probe.ready.checks.database.status === 'up'
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                {probe.ready.checks.database.status === 'up'
                  ? `Sẵn sàng (${probe.ready.checks.database.latencyMs ?? 0} ms)`
                  : probe.ready.checks.database.status === 'not_configured'
                    ? 'Chưa cấu hình DATABASE_URL'
                    : 'Không kết nối được DB'}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Readiness: <code>{probe.ready.status}</code>
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">Supabase Auth Public Env</span>
              </div>
              <p className="mt-2 text-sm font-semibold text-slate-200">
                {isSupabaseConfigured ? 'Đã khai báo URL & Anon Key' : 'Đang dùng cấu hình mẫu M0'}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Xác thực Host &amp; Guest sẽ kích hoạt ở M1.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
