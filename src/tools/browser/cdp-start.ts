import { AsyncLocalStorage } from "node:async_hooks";
import { channel } from "node:diagnostics_channel";
import { Socket } from "node:net";

// Playwright has no cancellation signal for connectOverCDP. A stalled
// discovery request or WebSocket handshake can hold Node open even when
// nobody awaits it. Observe only sockets created inside this one call.
// Never keep the subscription (or touch established sessions) afterwards.
export async function connectUntilShutdown<T>(
  signal: AbortSignal,
  connect: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const scope = new AsyncLocalStorage<boolean>();
  const sockets = new Set<Socket>();
  const clients = channel("net.client.socket");
  const cancel = () => {
    for (const socket of sockets) socket.destroy();
  };
  const observe = (event: unknown) => {
    if (!scope.getStore()) return;
    const { socket } = event as { socket: Socket };
    if (!(socket instanceof Socket)) return;
    sockets.add(socket);
    if (signal.aborted) socket.destroy();
  };
  clients.subscribe(observe);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    return await scope.run(true, connect);
  } finally {
    signal.removeEventListener("abort", cancel);
    clients.unsubscribe(observe);
    scope.disable();
  }
}
