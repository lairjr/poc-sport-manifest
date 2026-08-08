/**
 * Recording client A: runs a scripted game through its local Runtime
 * (validate → apply → resolveCounters) and pushes each ACCEPTED operation to
 * the SyncEngine. Rejected ops never cross the wire — they never happened.
 * Operations only cross the boundary (user decision; deviates from §4.6).
 */

import { Socket } from "phoenix";
import { Manifest } from "./engine";
import { GameScript, GameResult, runScriptedGame } from "./game_runner";
import { joinGame, pushOperation, pushEndGame } from "./channel";

export async function recordGame(
  socket: Socket,
  manifest: Manifest,
  script: GameScript
): Promise<GameResult> {
  // Local end-to-end run first — this IS the client-side gate
  // (validate → apply → resolveCounters over the whole script).
  const result = runScriptedGame(manifest, script);

  const { channel } = await joinGame(socket, script.game_id);
  for (const op of result.accepted_ops) {
    await pushOperation(channel, op); // awaited: server seq order == script order
  }
  await pushEndGame(channel, script.final_clock);
  channel.leave();

  return result;
}
