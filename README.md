# ⚠️ DISPOSABLE PoC — DO NOT SHIP

**GC-103 / RFC-0005 §8, step 2.** This code exists to prove the Sport Manifest / Sport Runtime / Platform Engine architecture end to end. It is a spike: no tests-as-contract, no production hardening, **delete after the gate report lands on GC-103**. Nothing here may be imported by go-champs-app, go-champs-web, go_champs_api, or go_champs_scoreboard.

## Architecture under test

```
recording client A (TS) ──ops──▶ SyncEngine (Elixir/Phoenix, Docker)
                                     │ broadcast          │ stream (replay+live)
                                     ▼                    ▼
                            mirror client B (TS)   projection service (TS)
                            (own Runtime,          (same engine code clients ship:
                             must converge          per-game counters, tournament
                             byte-for-byte)         aggregation, derived formulas)
```

- Manifest: `manifest/basketball_3x3.json` — 4 catalog operations, aggregation block per RFC-0005 §4.2/§4.3.
- Runtime (TS): `apply`, `validate`, `prompts`, `isFinished`, `resolveCounters` (§4.5).
- Expression language (§4.4): `+ - * /`, `ratio(a,b)` with `ratio(a,0)=0`; fixed-point 3 decimals; round-half-up on final result; evaluation in exact BigInt rationals — **no floats anywhere**.

## How to run

```bash
# 1. SyncEngine (leave running; host port 4321 — 4000/4001 are taken by the devcontainers)
cd sync_engine && docker run --rm --name poc-sync-engine -p 4321:4000 -v "$PWD":/app -w /app elixir:1.18 \
  sh -c "mix local.hex --force && mix local.rebar --force && mix deps.get && mix run --no-halt"

# 2. Full pipeline: starts mirror B + projection, runs client A through both games, compares
cd ts && npm install && npm run poc
```

`npm run poc` exits 0 only if every gate passes.

## Gates (acceptance criteria of GC-103)

1. Scripted sequences run end to end (`validate` → `apply` → `resolveCounters`) for 2 games, 4 op types.
2. Client A per-game `field_goal_percentage` == projection per-game value, byte-for-byte; projection tournament value over summed counters equals the same string (`"75.000"` for `home-1` by construction: 3/4 and 6/8).
3. Mirror client B converges byte-for-byte with client A (broadcast path).
4. `ratio(a,0)` → `"0.000"`; half-up edge `ratio(80001, 200000) * 100` → `"40.001"`.
5. `check_disqualification_threshold` fires on `away-2`'s 5th personal foul; re-entry substitution rejected by `validate`; `prompts` emits `substitute-required`.

## Findings

**Result: all gates passed** (2026-08-08, full report in `out/gate_report.txt` — 77 checks). The architecture holds end to end: manifest-driven counter application, named `state_effects` in the Runtime, full-vector `resolveCounters`, op-streaming through Phoenix channels with catch-up replay, and identical derived stats on every consumer.

Spec feedback for RFC-0005:

1. **§4.4 leaves intermediate precision undefined.** "Fixed-point, 3 decimals" plus "rounding only on the final result" is only implementable deterministically if intermediates are exact. This PoC used exact rational arithmetic (BigInt) — any implementation that truncates intermediates to 3 decimals would produce different bytes. The spec should say explicitly: intermediates are exact rationals (or define an intermediate scale).
2. **`prompts(state, last_op)` worked as specced** — the disqualification prompt needed the last operation to know which foul triggered it; the §7 risk note (snapshot alone is insufficient) is real and observed.
3. **Catch-up replay needs an "ended" marker.** A late subscriber must learn the game is over (and the final clock) from the backlog, or it hangs waiting for `game_ended`. The op log alone wasn't enough — session/game lifecycle state travels beside it. Relevant to RFC-0004/RFC-0008 boundary.
4. **Lineups/final_clock are out-of-band in this PoC** (read from the script files, not the op stream). In production these are `setup`/`session` namespace operations — step 3's inventory translation must cover them or replicas can't bootstrap from the stream alone.
5. **`fouls_game_disqualifying` classification confirmed**: threshold logic (`statistics.ex:150`) sat naturally in a named `state_effect`; no pressure to add conditionals to the expression language.

## Deviations from ticket/RFC wording

1. Ticket says "Elixir side sums vectors and applies the same formula". Here Elixir is the **SyncEngine** (store / broadcast / stream); aggregation + formula run in the TS projection service — the same engine code recording clients ship. Consequence: the two-language expression-determinism proof (F1/C2) is **not** exercised by this PoC; both gate sides are TypeScript. Open item for step 3/4 or RFC-0006.
2. RFC-0005 §4.6 says the counter **vector** crosses the client→api boundary. Here **operations only** cross to the SyncEngine; the projection derives counters by running the engine over the op stream. This PoC therefore tests op-streaming sync, not vector emission.
