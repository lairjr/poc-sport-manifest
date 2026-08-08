/**
 * Mirror client B: subscribes to a game's broadcasts, applies every received
 * op through its OWN Runtime instance, and produces final vectors + derived
 * stats when "game_ended" arrives. Convergence gate: byte-for-byte equal to
 * client A's local result.
 */

import { Socket } from "phoenix";
import { Manifest, Counters } from "./engine";
import { WireOperation, Lineups } from "./runtime";
import { replayOps } from "./game_runner";
import { joinGame, BacklogReply } from "./channel";

export interface MirrorResult {
  vectors: Record<string, Counters>;
  derived: Record<string, Record<string, string>>;
  received_ops: number;
}

export function mirrorGame(
  socket: Socket,
  manifest: Manifest,
  gameId: string,
  lineups: Lineups
): { done: Promise<MirrorResult> } {
  const ops: WireOperation[] = [];

  const done = new Promise<MirrorResult>((resolve, reject) => {
    joinGame(socket, gameId)
      .then(({ channel, backlog }: { channel: ReturnType<Socket["channel"]>; backlog: BacklogReply }) => {
        for (const entry of backlog.ops) ops.push(entry.op);

        channel.on("operation_applied", (msg: { seq: number; op: WireOperation }) => {
          ops.push(msg.op);
        });

        channel.on("game_ended", (msg: { final_clock: { period: number; time: number } }) => {
          try {
            const { vectors, derived } = replayOps(manifest, gameId, lineups, ops, msg.final_clock);
            channel.leave();
            resolve({ vectors, derived, received_ops: ops.length });
          } catch (err) {
            reject(err);
          }
        });

        if (backlog.ended) {
          const { vectors, derived } = replayOps(manifest, gameId, lineups, ops, backlog.ended);
          channel.leave();
          resolve({ vectors, derived, received_ops: ops.length });
        }
      })
      .catch(reject);
  });

  return { done };
}
