/**
 * basketball_3x3 Sport Runtime — the code half of the sport (RFC-0005 §4.5).
 * Implements the 5-method interface. State effects are declared by name in the
 * manifest (§4.3); this module is who implements them.
 */

import {
  Manifest,
  Counters,
  findOperation,
  applyCounterDeltas,
} from "./engine";

export type TeamSide = "home" | "away";

export interface WireOperation {
  key: string;
  team: TeamSide;
  player_id?: string;
  payload?: { bench_player_id: string; playing_player_id: string | null };
  clock: { period: number; time: number };
}

export interface PlayerRuntimeState {
  id: string;
  team: TeamSide;
  courtState: "playing" | "bench";
  disqualified: boolean;
  counters: Counters; // additive counters only
  plusMinus: number; // produced_by_runtime
}

export interface GameState {
  gameId: string;
  clock: { period: number; time: number };
  players: Record<string, PlayerRuntimeState>;
}

export interface Lineups {
  home: { playing: string[]; bench: string[] };
  away: { playing: string[]; bench: string[] };
}

const DISQUALIFICATION_THRESHOLD = 5; // personal fouls; mirrors the threshold pattern of statistics.ex:150

export function initGameState(gameId: string, lineups: Lineups): GameState {
  const players: Record<string, PlayerRuntimeState> = {};
  for (const team of ["home", "away"] as TeamSide[]) {
    for (const courtState of ["playing", "bench"] as const) {
      for (const id of lineups[team][courtState]) {
        players[id] = { id, team, courtState, disqualified: false, counters: {}, plusMinus: 0 };
      }
    }
  }
  return { gameId, clock: { period: 1, time: 600 }, players };
}

export type ValidationResult = { ok: true } | { ok: false; error: string };

export interface Prompt {
  type: string;
  team: TeamSide;
  player_id: string;
}

export interface SportRuntime {
  validate(state: GameState, op: WireOperation): ValidationResult;
  apply(state: GameState, op: WireOperation): GameState;
  prompts(state: GameState, lastOp: WireOperation | null): Prompt[];
  isFinished(state: GameState): boolean;
  resolveCounters(state: GameState, playerId: string): Counters;
}

export function createRuntime(manifest: Manifest): SportRuntime {
  const playerStatDefs = manifest.aggregation.player;

  function validate(state: GameState, op: WireOperation): ValidationResult {
    const def = findOperation(manifest, op.key);
    if (!def) return { ok: false, error: `unknown operation '${op.key}'` };

    if (op.key === "substitute-player") {
      const incoming = state.players[op.payload!.bench_player_id];
      if (!incoming) return { ok: false, error: `unknown player '${op.payload!.bench_player_id}'` };
      if (incoming.disqualified)
        return { ok: false, error: `player '${incoming.id}' is disqualified and cannot re-enter` };
      if (incoming.courtState === "playing")
        return { ok: false, error: `player '${incoming.id}' is already on court` };
    } else {
      const target = state.players[op.player_id!];
      if (!target) return { ok: false, error: `unknown player '${op.player_id}'` };
      if (target.disqualified)
        return { ok: false, error: `player '${target.id}' is disqualified` };
    }
    return { ok: true };
  }

  function apply(state: GameState, op: WireOperation): GameState {
    const def = findOperation(manifest, op.key);
    if (!def) throw new Error(`apply() on unknown operation '${op.key}'`);

    const next: GameState = {
      ...state,
      clock: { ...op.clock },
      players: Object.fromEntries(
        Object.entries(state.players).map(([id, p]) => [id, { ...p, counters: { ...p.counters } }])
      ),
    };

    // 1. Generic counter application — Platform Engine, driven purely by manifest data.
    if (def.counter_deltas.length > 0) {
      const target = next.players[op.player_id!];
      target.counters = applyCounterDeltas(target.counters, def.counter_deltas);
    }

    // 2. produced_by_runtime: plus_minus accrues for every on-court player on a made basket.
    if (op.key === "two-point-made") {
      for (const p of Object.values(next.players)) {
        if (p.courtState !== "playing") continue;
        p.plusMinus += p.team === op.team ? 2 : -2;
      }
    }

    // 3. Named state_effects from the catalog — the code half the manifest only names.
    for (const effect of def.state_effects) {
      switch (effect) {
        case "check_disqualification_threshold": {
          const target = next.players[op.player_id!];
          if ((target.counters["fouls_personal"] ?? 0) >= DISQUALIFICATION_THRESHOLD) {
            target.disqualified = true;
            target.courtState = "bench";
          }
          break;
        }
        case "update_on_court_state": {
          const { bench_player_id, playing_player_id } = op.payload!;
          if (playing_player_id !== null) {
            next.players[playing_player_id].courtState = "bench";
          }
          next.players[bench_player_id].courtState = "playing";
          break;
        }
        default:
          throw new Error(`state_effect '${effect}' not implemented by this runtime`);
      }
    }

    return next;
  }

  function prompts(state: GameState, lastOp: WireOperation | null): Prompt[] {
    if (!lastOp) return [];
    if (lastOp.key === "personal-foul") {
      const target = state.players[lastOp.player_id!];
      if (target.disqualified) {
        return [{ type: "substitute-required", team: target.team, player_id: target.id }];
      }
    }
    return [];
  }

  function isFinished(state: GameState): boolean {
    return state.clock.period >= manifest.recording.clock.periods && state.clock.time === 0;
  }

  function resolveCounters(state: GameState, playerId: string): Counters {
    const player = state.players[playerId];
    if (!player) throw new Error(`unknown player '${playerId}'`);
    // Full canonical vector (§4.6): every additive + produced_by_runtime key, zero-filled.
    const vector: Counters = {};
    for (const stat of playerStatDefs) {
      if (stat.kind === "additive") vector[stat.key] = player.counters[stat.key] ?? 0;
      if (stat.kind === "produced_by_runtime") vector[stat.key] = player.plusMinus;
    }
    return vector;
  }

  return { validate, apply, prompts, isFinished, resolveCounters };
}
