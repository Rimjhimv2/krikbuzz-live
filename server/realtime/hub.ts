import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { MatchStore } from '../db/store.js';
import type { BallRecord, RealtimeEvent } from '../db/types.js';
import { computeScoreboard } from '../cricket/engine.js';
import type { PubSubBroker } from './pubsub.js';

interface ClientState {
  ws: WebSocket;
  matchId: string;
  mode: 'replaying' | 'live';
  buffer: Array<{ wire: string; seq?: number }>;
  highestSentSeq: number;
  isAlive: boolean;
}

export class RealtimeHub {
  private wss: WebSocketServer;
  private rooms = new Map<string, Set<ClientState>>();
  private store: MatchStore;
  private broker: PubSubBroker;
  private unsubBroker: () => void;
  private heartbeatTimer: NodeJS.Timeout;
  private lastActivityAt = 0;

  constructor(store: MatchStore, broker: PubSubBroker) {
    this.store = store;
    this.broker = broker;
    this.wss = new WebSocketServer({
      noServer: true,
      perMessageDeflate: false,
    });

    this.unsubBroker = this.broker.subscribe((event) => {
      this.deliverLocal(event);
    });

    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.rooms.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            client.ws.terminate();
            continue;
          }
          client.isAlive = false;
          if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.ping();
          }
        }
      }
    }, 25_000);
  }

  markActivity(): void {
    this.lastActivityAt = Date.now();
  }

  hasActiveInterest(matchId?: string): boolean {
    if (matchId) {
      const room = this.rooms.get(matchId);
      if (room && room.size > 0) return true;
    } else {
      for (const room of this.rooms.values()) {
        if (room.size > 0) return true;
      }
    }
    return Date.now() - this.lastActivityAt < 60_000;
  }

  getConnectionCount(matchId?: string): number {
    if (matchId) {
      return this.rooms.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '';
    const parsedSince = hasSince ? Number(sinceParam) : NaN;
    const sinceSeq = hasSince && Number.isFinite(parsedSince) && parsedSince >= 0 ? Math.floor(parsedSince) : null;

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      void this.onConnection(ws, matchId, sinceSeq);
    });
  }

  private async onConnection(ws: WebSocket, matchId: string, sinceSeq: number | null): Promise<void> {
    this.markActivity();
    const match = await this.store.getMatch(matchId);
    if (!match) {
      ws.close(4004, 'Match not found');
      return;
    }

    const client: ClientState = {
      ws,
      matchId,
      mode: 'replaying',
      buffer: [],
      highestSentSeq: sinceSeq ?? -1,
      isAlive: true,
    };

    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    room.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      room?.delete(client);
      if (room && room.size === 0) {
        this.rooms.delete(matchId);
      }
    });

    ws.on('error', () => {
      room?.delete(client);
    });

    try {
      const cycleBalls = await this.store.getBallsForCycle(matchId, match.cycle);
      const scoreboard = computeScoreboard(match, cycleBalls);

      if (sinceSeq !== null) {
        // Replay every missed ball with seq > sinceSeq in ascending order BEFORE live ones
        const missed = await this.store.getBallsSince(matchId, sinceSeq, 500);
        if (ws.readyState !== WebSocket.OPEN) return;

        // Send lightweight meta snapshot first if helpful? Wait: keep replay clean:
        // Send each missed ball as { type: "ball", ...ball, ball, scoreboard? }
        // Only attach scoreboard to the final replayed ball (or compute incrementally) so payload stays tiny!
        for (let i = 0; i < missed.length; i++) {
          const b = missed[i];
          const msg: Record<string, unknown> = {
            type: 'ball',
            ...b,
            ball: b,
            replayed: true,
          };
          if (i === missed.length - 1) {
            msg.scoreboard = scoreboard;
          }
          ws.send(JSON.stringify(msg));
          if (b.seq > client.highestSentSeq) {
            client.highestSentSeq = b.seq;
          }
        }
      } else {
        // Fresh UI connection without explicit since: send full snapshot (recent balls, chat, summaries)
        const [chat, summaries] = await Promise.all([
          this.store.getChatMessages(matchId, 40),
          this.store.getInningsSummaries(matchId, match.cycle),
        ]);
        if (ws.readyState !== WebSocket.OPEN) return;
        const latestSeq = cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1].seq : match.lastSeq;
        client.highestSentSeq = Math.max(client.highestSentSeq, latestSeq);
        ws.send(
          JSON.stringify({
            type: 'snapshot',
            matchId,
            match,
            scoreboard,
            balls: cycleBalls.slice(-60),
            chat,
            summaries,
          }),
        );
      }

      // Atomically drain buffered live events arrived during replay
      if (ws.readyState === WebSocket.OPEN) {
        for (const item of client.buffer) {
          if (item.seq !== undefined) {
            if (item.seq <= client.highestSentSeq) continue;
            client.highestSentSeq = item.seq;
          }
          ws.send(item.wire);
        }
      }
      client.buffer = [];
      client.mode = 'live';
    } catch {
      ws.close(1011, 'Replay failed');
    }
  }

  async publish(event: RealtimeEvent): Promise<void> {
    await this.broker.publish(event);
  }

  private deliverLocal(event: RealtimeEvent): void {
    const room = this.rooms.get(event.matchId);
    if (!room || room.size === 0) return;

    const wireObj = {
      type: event.type,
      matchId: event.matchId,
      ...event.payload,
    };
    const wire = JSON.stringify(wireObj);
    const seq = event.type === 'ball' && typeof event.payload.seq === 'number' ? event.payload.seq : undefined;

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      if (client.mode === 'replaying') {
        client.buffer.push({ wire, seq });
        continue;
      }
      if (seq !== undefined) {
        if (seq <= client.highestSentSeq) continue;
        client.highestSentSeq = seq;
      }
      client.ws.send(wire);
    }
  }

  async broadcastBall(ball: BallRecord, scoreboard: ReturnType<typeof computeScoreboard>): Promise<void> {
    await this.publish({
      type: 'ball',
      matchId: ball.matchId,
      payload: {
        ...ball,
        ball,
        scoreboard,
      },
    });
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    this.unsubBroker();
    for (const room of this.rooms.values()) {
      for (const client of room) {
        client.ws.close(1001, 'Server shutting down');
      }
    }
    this.rooms.clear();
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
