/**
 * Thin wrapper around the phoenix npm client for node (no browser WebSocket —
 * ws polyfill injected). Shared by recording client, mirror client and
 * projection service.
 */

import { Socket, Channel } from "phoenix";
import WebSocket from "ws";
import { WireOperation } from "./runtime";

export const SYNC_ENGINE_URL = process.env.SYNC_ENGINE_URL ?? "ws://localhost:4321/socket";

export interface BacklogReply {
  ops: { seq: number; op: WireOperation }[];
  ended: { period: number; time: number } | null;
}

export function connect(): Socket {
  const socket = new Socket(SYNC_ENGINE_URL, {
    transport: WebSocket as unknown as new (url: string) => object,
    reconnectAfterMs: () => 500,
  });
  socket.connect();
  return socket;
}

export function joinGame(
  socket: Socket,
  gameId: string,
  afterSeq = 0
): Promise<{ channel: Channel; backlog: BacklogReply }> {
  return new Promise((resolve, reject) => {
    const channel = socket.channel(`game:${gameId}`, { after_seq: afterSeq });
    channel
      .join()
      .receive("ok", (backlog: BacklogReply) => resolve({ channel, backlog }))
      .receive("error", (err: unknown) => reject(new Error(`join game:${gameId} failed: ${JSON.stringify(err)}`)))
      .receive("timeout", () => reject(new Error(`join game:${gameId} timed out`)));
  });
}

export function pushOperation(channel: Channel, op: WireOperation): Promise<number> {
  return new Promise((resolve, reject) => {
    channel
      .push("operation", { op })
      .receive("ok", (reply: { seq: number }) => resolve(reply.seq))
      .receive("error", (err: unknown) => reject(new Error(`operation push failed: ${JSON.stringify(err)}`)))
      .receive("timeout", () => reject(new Error("operation push timed out")));
  });
}

export function pushEndGame(channel: Channel, finalClock: { period: number; time: number }): Promise<void> {
  return new Promise((resolve, reject) => {
    channel
      .push("end_game", { final_clock: finalClock })
      .receive("ok", () => resolve())
      .receive("error", (err: unknown) => reject(new Error(`end_game push failed: ${JSON.stringify(err)}`)))
      .receive("timeout", () => reject(new Error("end_game push timed out")));
  });
}
