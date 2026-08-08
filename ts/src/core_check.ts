/**
 * Offline sanity check of the core (no network): engine parity vectors,
 * both scripted games end to end, threshold/prompt/rejection assertions.
 * Run: npm run core-check
 */

import { loadManifest, sumAdditive, evaluateDerived } from "./engine";
import { evaluate, countersEnv } from "./expression";
import { toFixed3, fromInt, ratio } from "./fixed_point";
import { loadScript, runScriptedGame } from "./game_runner";

let failures = 0;

function check(label: string, actual: string | boolean, expected: string | boolean): void {
  const pass = actual === expected;
  if (!pass) failures++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}  →  ${actual}${pass ? "" : ` (expected ${expected})`}`);
}

const root = new URL("../..", import.meta.url).pathname;
const manifest = loadManifest(`${root}manifest/basketball_3x3.json`);

console.log("— engine parity checks (§4.4) —");
check("ratio(a, 0) = 0", toFixed3(ratio(fromInt(7), fromInt(0))), "0.000");
check(
  "half-up edge: ratio(80001, 200000) * 100 = 40.0005 → 40.001",
  toFixed3(evaluate("ratio(a, b) * 100", countersEnv({ a: 80001, b: 200000 }))),
  "40.001"
);
check(
  "fgp formula 3/4",
  toFixed3(
    evaluate("ratio(field_goals_made, field_goals_made + field_goals_missed) * 100",
      countersEnv({ field_goals_made: 3, field_goals_missed: 1 }))
  ),
  "75.000"
);
check("1/3 rounds to 3 decimals", toFixed3(evaluate("ratio(a, b) * 100", countersEnv({ a: 1, b: 3 }))), "33.333");
check("2/3 half-up", toFixed3(evaluate("ratio(a, b) * 100", countersEnv({ a: 2, b: 3 }))), "66.667");

console.log("— scripted games end to end —");
const game1 = runScriptedGame(manifest, loadScript(`${root}scripts/game_1.json`));
const game2 = runScriptedGame(manifest, loadScript(`${root}scripts/game_2.json`));

check("game_1 finished", game1.finished, true);
check("game_2 finished", game2.finished, true);
check("game_1 home-1 fgp", game1.derived["home-1"]["field_goal_percentage"], "75.000");
check("game_2 home-1 fgp", game2.derived["home-1"]["field_goal_percentage"], "75.000");
check("game_1 home-3 zero attempts → 0.000", game1.derived["home-3"]["field_goal_percentage"], "0.000");
check("game_1 away-2 reached 5 fouls", String(game1.vectors["away-2"]["fouls_personal"]), "5");
check(
  "disqualification prompt emitted",
  game1.prompts.some((p) => p.prompts.some((x) => x.type === "substitute-required" && x.player_id === "away-2")),
  true
);
check("re-entry substitution rejected", game1.rejected.length === 1, true);

console.log("— tournament aggregation over both games (same formula, summed counters) —");
const totals = sumAdditive(manifest.aggregation.player, [game1.vectors["home-1"], game2.vectors["home-1"]]);
const tournamentDerived = evaluateDerived(manifest.aggregation.player, totals);
check("home-1 tournament counters 9/12", `${totals["field_goals_made"]}/${totals["field_goals_made"] + totals["field_goals_missed"]}`, "9/12");
check("home-1 tournament fgp == per-game fgp", tournamentDerived["field_goal_percentage"], "75.000");

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall core checks passed");
