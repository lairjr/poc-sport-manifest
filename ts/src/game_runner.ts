/**
 * Shared script runner: feeds a scripted game through the Runtime
 * (validate → apply → resolveCounters), collecting per-player vectors,
 * derived stats, prompts and assertion results. Used by the recording
 * client (from the script file) and by core_check (offline).
 */

import { readFileSync } from "node:fs";
import { Manifest, Counters, evaluateDerived } from "./engine";
import {
  createRuntime,
  initGameState,
  GameState,
  WireOperation,
  Lineups,
  Prompt,
} from "./runtime";

export interface ScriptedOperation extends WireOperation {
  expect?: "rejected";
}

export interface GameScript {
  game_id: string;
  lineups: Lineups;
  operations: ScriptedOperation[];
  final_clock: { period: number; time: number };
}

export interface GameResult {
  game_id: string;
  /** ops accepted by validate, in order — what the recording client pushes to the SyncEngine */
  accepted_ops: WireOperation[];
  /** full canonical counter vector per player (§4.6) */
  vectors: Record<string, Counters>;
  /** derived stats per player, canonical 3-decimal strings */
  derived: Record<string, Record<string, string>>;
  /** prompts observed during the run, tagged with the op index that produced them */
  prompts: { after_op_index: number; prompts: Prompt[] }[];
  rejected: { op_index: number; error: string }[];
  finished: boolean;
}

export function loadScript(path: string): GameScript {
  return JSON.parse(readFileSync(path, "utf8")) as GameScript;
}

export function runScriptedGame(manifest: Manifest, script: GameScript): GameResult {
  const runtime = createRuntime(manifest);
  let state: GameState = initGameState(script.game_id, script.lineups);

  const result: GameResult = {
    game_id: script.game_id,
    accepted_ops: [],
    vectors: {},
    derived: {},
    prompts: [],
    rejected: [],
    finished: false,
  };

  script.operations.forEach((scriptedOp, index) => {
    const { expect, ...op } = scriptedOp;
    const verdict = runtime.validate(state, op);

    if (!verdict.ok) {
      if (expect !== "rejected") {
        throw new Error(`op #${index} (${op.key}) unexpectedly rejected: ${verdict.error}`);
      }
      result.rejected.push({ op_index: index, error: verdict.error });
      return;
    }
    if (expect === "rejected") {
      throw new Error(`op #${index} (${op.key}) expected rejection but validate passed`);
    }

    state = runtime.apply(state, op);
    result.accepted_ops.push(op);

    const pending = runtime.prompts(state, op);
    if (pending.length > 0) result.prompts.push({ after_op_index: index, prompts: pending });
  });

  state = { ...state, clock: { ...script.final_clock } };
  result.finished = runtime.isFinished(state);

  for (const playerId of Object.keys(state.players)) {
    const vector = runtime.resolveCounters(state, playerId);
    result.vectors[playerId] = vector;
    result.derived[playerId] = evaluateDerived(manifest.aggregation.player, vector);
  }

  return result;
}

/**
 * Replay a stream of already-accepted ops (mirror client / projection path).
 * Validates each op too — a broadcast op failing validation on a converged
 * replica would itself be a determinism failure.
 */
export function replayOps(
  manifest: Manifest,
  gameId: string,
  lineups: Lineups,
  ops: WireOperation[],
  finalClock: { period: number; time: number }
): { vectors: Record<string, Counters>; derived: Record<string, Record<string, string>> } {
  const runtime = createRuntime(manifest);
  let state: GameState = initGameState(gameId, lineups);

  for (const op of ops) {
    const verdict = runtime.validate(state, op);
    if (!verdict.ok) throw new Error(`replay diverged: op ${op.key} rejected: ${verdict.error}`);
    state = runtime.apply(state, op);
  }

  state = { ...state, clock: { ...finalClock } };
  const vectors: Record<string, Counters> = {};
  const derived: Record<string, Record<string, string>> = {};
  for (const playerId of Object.keys(state.players)) {
    vectors[playerId] = runtime.resolveCounters(state, playerId);
    derived[playerId] = evaluateDerived(manifest.aggregation.player, vectors[playerId]);
  }
  return { vectors, derived };
}
