/**
 * Platform Engine slice (sport-agnostic): manifest loading, counter_deltas
 * application, derived-stat evaluation, tournament aggregation of additive
 * counters. This is the code every consumer shares — recording clients,
 * mirror clients and the projection service (RFC-0005 §1).
 */

import { readFileSync } from "node:fs";
import { evaluate, countersEnv } from "./expression";
import { toFixed3 } from "./fixed_point";

export interface CounterDelta {
  stat_key: string;
  delta: number;
}

export interface OperationDef {
  key: string;
  namespace: "game" | "setup" | "session";
  owner_role: string;
  target_entity: string;
  payload_fields: { name: string; type: string }[];
  counter_deltas: CounterDelta[];
  state_effects: string[];
}

export interface StatDef {
  key: string;
  kind: "additive" | "derived" | "max" | "min" | "produced_by_runtime";
  formula?: string;
  unit: string;
}

export interface Manifest {
  meta: { sport_id: string; manifest_version: string; runtime_min: string };
  recording: {
    entities: string[];
    clock: { periods: number; period_seconds: number };
    roles: string[];
    operations: OperationDef[];
  };
  aggregation: Record<string, StatDef[]>;
}

export function loadManifest(path: string): Manifest {
  const manifest = JSON.parse(readFileSync(path, "utf8")) as Manifest;
  // sanity: every counter_delta must point at an additive stat of the target entity level
  for (const op of manifest.recording.operations) {
    for (const cd of op.counter_deltas) {
      const stat = (manifest.aggregation[op.target_entity] ?? []).find((s) => s.key === cd.stat_key);
      if (!stat) throw new Error(`op ${op.key}: counter_delta targets unknown stat '${cd.stat_key}'`);
      if (stat.kind !== "additive")
        throw new Error(`op ${op.key}: counter_delta targets non-additive stat '${cd.stat_key}'`);
      if (cd.delta <= 0) throw new Error(`op ${op.key}: delta must be a fixed positive increment (§4.3)`);
    }
  }
  return manifest;
}

export function findOperation(manifest: Manifest, key: string): OperationDef | undefined {
  return manifest.recording.operations.find((op) => op.key === key);
}

/** Counters for one entity: plain integer map (additive + produced_by_runtime). */
export type Counters = Record<string, number>;

export function applyCounterDeltas(counters: Counters, deltas: CounterDelta[]): Counters {
  const next = { ...counters };
  for (const { stat_key, delta } of deltas) {
    next[stat_key] = (next[stat_key] ?? 0) + delta;
  }
  return next;
}

/**
 * Evaluate every derived stat of an entity level over a counter vector.
 * Same call for game-level (one game's counters) and tournament-level
 * (summed counters) — that is F1 by construction.
 */
export function evaluateDerived(statDefs: StatDef[], counters: Counters): Record<string, string> {
  const out: Record<string, string> = {};
  for (const stat of statDefs) {
    if (stat.kind !== "derived") continue;
    if (!stat.formula) throw new Error(`derived stat '${stat.key}' missing formula`);
    out[stat.key] = toFixed3(evaluate(stat.formula, countersEnv(counters)));
  }
  return out;
}

/** Sum additive counters across game vectors. produced_by_runtime is NOT aggregated (RFC-0005 §7 open gap). */
export function sumAdditive(statDefs: StatDef[], vectors: Counters[]): Counters {
  const additiveKeys = statDefs.filter((s) => s.kind === "additive").map((s) => s.key);
  const totals: Counters = {};
  for (const key of additiveKeys) {
    totals[key] = vectors.reduce((acc, v) => acc + (v[key] ?? 0), 0);
  }
  return totals;
}
