/**
 * Byte-for-byte gates. Every comparison is exact string equality over
 * canonical serializations — no numeric tolerance anywhere.
 */

import { Counters } from "./engine";

export interface GateReport {
  passed: boolean;
  lines: string[];
}

export function newReport(): GateReport {
  return { passed: true, lines: [] };
}

export function gate(report: GateReport, label: string, actual: string, expected: string): void {
  const pass = actual === expected;
  if (!pass) report.passed = false;
  report.lines.push(`${pass ? "PASS" : "FAIL"}  ${label}  →  ${actual}${pass ? "" : `  (expected ${expected})`}`);
}

/** Canonical serialization of a counter vector: sorted keys, `k=v` joined. */
export function canonicalVector(counters: Counters): string {
  return Object.keys(counters)
    .sort()
    .map((k) => `${k}=${counters[k]}`)
    .join(",");
}

export function canonicalDerived(derived: Record<string, string>): string {
  return Object.keys(derived)
    .sort()
    .map((k) => `${k}=${derived[k]}`)
    .join(",");
}

/** Compare two per-player maps byte-for-byte via canonical serialization. */
export function gateVectorMaps(
  report: GateReport,
  label: string,
  a: Record<string, Counters>,
  b: Record<string, Counters>
): void {
  const players = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const p of [...players].sort()) {
    gate(report, `${label} [${p}]`, canonicalVector(b[p] ?? {}), canonicalVector(a[p] ?? {}));
  }
}

export function gateDerivedMaps(
  report: GateReport,
  label: string,
  a: Record<string, Record<string, string>>,
  b: Record<string, Record<string, string>>
): void {
  const players = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const p of [...players].sort()) {
    gate(report, `${label} [${p}]`, canonicalDerived(b[p] ?? {}), canonicalDerived(a[p] ?? {}));
  }
}
