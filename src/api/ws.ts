import { useEffect, useRef, useState } from 'react';
import type { BallEvent, ChatMessage, InningsSummary, LeaderboardEntry, MatchInfo, Scoreboard } from '../types';

export type WsStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface WsHandlers {
  onSnapshot: (data: {
    match: MatchInfo;
    scoreboard: Scoreboard;
    balls: BallEvent[];
    chat: ChatMessage[];
    summaries: InningsSummary[];
  }) => void;
  onBall: (ball: BallEvent, scoreboard?: Scoreboard, replayed?: boolean) => void;
  onCommentary: (seq: number, commentary: string, source: 'llm' | 'fallback') => void;
  onChat: (message: ChatMessage) => void;
  onLeaderboard: (leaderboard: LeaderboardEntry[]) => void;
  onInningsSummary: (summary: InningsSummary) => void;
  onMatchReset: (match: MatchInfo, scoreboard: Scoreboard) => void;
}

export function useMatchSocket(matchId: string, lastSeqRef: React.MutableRefObject<number>, handlers: WsHandlers) {
  const [status, setStatus] = useState<WsStatus>(navigator.onLine ? 'connecting' : 'offline');
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closedByEffect = false;
    let reconnectAttempt = 0;
    let retryTimer: number | null = null;

    const connect = () => {
      if (closedByEffect) return;
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      const isReconnect = lastSeqRef.current > 0 || reconnectAttempt > 0;
      setStatus(isReconnect ? 'reconnecting' : 'connecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const sincePart = lastSeqRef.current > 0 ? `&since=${lastSeqRef.current}` : '';
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}${sincePart}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        reconnectAttempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'snapshot') {
            handlersRef.current.onSnapshot(msg);
          } else if (msg.type === 'ball') {
            const ball: BallEvent = msg.ball || msg;
            if (!msg.replayed && ball.timestamp) {
              const delta = Date.now() - new Date(ball.timestamp).getTime();
              if (delta >= 0 && delta < 30_000) {
                setLastLatencyMs(delta);
              }
            }
            handlersRef.current.onBall(ball, msg.scoreboard, Boolean(msg.replayed));
          } else if (msg.type === 'commentary') {
            handlersRef.current.onCommentary(msg.seq, msg.commentary, msg.commentarySource);
          } else if (msg.type === 'chat') {
            handlersRef.current.onChat(msg.message);
          } else if (msg.type === 'leaderboard') {
            handlersRef.current.onLeaderboard(msg.leaderboard);
          } else if (msg.type === 'innings_summary') {
            handlersRef.current.onInningsSummary(msg.summary);
          } else if (msg.type === 'match_reset') {
            handlersRef.current.onMatchReset(msg.match, msg.scoreboard);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (closedByEffect) return;
        if (!navigator.onLine) {
          setStatus('offline');
          return;
        }
        setStatus('reconnecting');
        const delay = Math.min(5000, 400 * Math.pow(1.6, reconnectAttempt));
        reconnectAttempt += 1;
        retryTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleOnline = () => {
      if (retryTimer) window.clearTimeout(retryTimer);
      connect();
    };
    const handleOffline = () => {
      setStatus('offline');
      if (ws) ws.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      closedByEffect = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (retryTimer) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [matchId, lastSeqRef]);

  return { status, lastLatencyMs };
}
