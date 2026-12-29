'use client';

import type { MatchView, SocketAck } from '@thanhgaming/contracts';
import type { Socket } from 'socket.io-client';
import { ApiClientError, submitMatchActionHttp } from './api-client';

export async function dispatchMatchAction(params: {
  readonly matchId: string;
  readonly expectedStateVersion: number;
  readonly action: Record<string, unknown>;
  readonly socket: Socket | null;
  readonly onRequestResync?: () => void;
}): Promise<MatchView> {
  const idempotencyKey = crypto.randomUUID();

  if (params.socket?.connected) {
    try {
      const updated = await new Promise<MatchView>((resolve, reject) => {
        params.socket!.timeout(8_000).emit(
          'match:action',
          {
            matchId: params.matchId,
            idempotencyKey,
            expectedStateVersion: params.expectedStateVersion,
            action: params.action,
          },
          (timeoutErr: Error | null, ack?: SocketAck<MatchView>) => {
            if (timeoutErr) {
              reject(new Error('SOCKET_ACK_TIMEOUT'));
              return;
            }
            if (ack?.ok) {
              resolve(ack.data);
              return;
            }
            if (ack?.error.code === 'MATCH_STATE_VERSION_CONFLICT') {
              params.onRequestResync?.();
            }
            reject(
              new ApiClientError({
                status: ack?.error.code === 'MATCH_STATE_VERSION_CONFLICT' ? 409 : 400,
                code: ack?.error.code ?? 'INTERNAL_ERROR',
                message: ack?.error.message ?? 'Thao tác chưa hợp lệ.',
              }),
            );
          },
        );
      });
      return updated;
    } catch (err) {
      // Only fall back to HTTP using the exact same idempotencyKey when socket ack timed out
      if (!(err instanceof Error && err.message === 'SOCKET_ACK_TIMEOUT')) {
        throw err;
      }
      params.onRequestResync?.();
    }
  }

  try {
    return await submitMatchActionHttp(params.matchId, {
      idempotencyKey,
      expectedStateVersion: params.expectedStateVersion,
      action: params.action,
    });
  } catch (err) {
    if (
      err instanceof ApiClientError &&
      (err.code === 'MATCH_STATE_VERSION_CONFLICT' || err.status === 409)
    ) {
      params.onRequestResync?.();
    }
    throw err;
  }
}
