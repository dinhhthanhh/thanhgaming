import { io, type Socket } from 'socket.io-client';
import { fetchSocketToken } from './api-client';
import { getWebEnv } from './env';

export function createAuthenticatedRoomSocket(): Socket {
  const { socketUrl } = getWebEnv();

  return io(socketUrl, {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    withCredentials: true,
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 5_000,
    auth: (cb) => {
      void fetchSocketToken()
        .then((token) => {
          cb({ token });
        })
        .catch(() => {
          cb({});
        });
    },
  });
}
