import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { WsMessage } from '@family-os/shared';

let wss: WebSocketServer | null = null;

export function initWebSocketHub(server: HttpServer): WebSocketServer {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket) => {
    const hello: WsMessage = { type: 'connected', timestamp: new Date().toISOString() };
    socket.send(JSON.stringify(hello));

    socket.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed?.type === 'screensaver') {
          broadcast({ type: 'screensaver', active: Boolean(parsed.active) });
        }
      } catch {
        // Ignore malformed client frames
      }
    });
  });

  return wss;
}

export function broadcast(msg: WsMessage): void {
  if (!wss) return;
  const payload = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

export function broadcastInvalidate(scopes: string[], reason?: string): void {
  broadcast({ type: 'invalidate', scopes, reason });
}
