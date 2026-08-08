/**
 * End-to-end orchestration:
 *
 *   game_1: mirror B subscribed live; A records; projection joins AFTER the
 *           game ended → exercises catch-up backlog replay.
 *   game_2: projection joins BEFORE the game → exercises live streaming.
 *           mirror B live as well.
 *
 * Then all gates: A×B convergence, A×projection per-game derived stats,
 * tournament aggregation over summed counters, engine parity checks,
 * disqualification-threshold assertions.
 *
 * Each participant uses its own websocket connection — broadcast_from on the
 * server means a subscriber only ever sees ops it did not push itself.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { loadManifest } from "./engine";
import { evaluate, countersEnv } from "./expression";
import { toFixed3, fromInt, ratio } from "./fixed_point";
import { loadScript } from "./game_runner";
import { connect } from "./channel";
import { recordGame } from "./recording_client";
import { mirrorGame } from "./mirror_client";
import { projectGames } from "./projection_service";
import { newReport, gate, gateVectorMaps, gateDerivedMaps } from "./compare";

const root = new URL("../..", import.meta.url).pathname;
const manifest = loadManifest(`${root}manifest/basketball_3x3.json`);
const script1 = loadScript(`${root}scripts/game_1.json`);
const script2 = loadScript(`${root}scripts/game_2.json`);

async function main(): Promise<void> {
  const socketA = connect();
  const socketB = connect();
  const socketP = connect();

  console.log("=== game_1: mirror live, projection will catch up from backlog ===");
  const mirror1 = mirrorGame(socketB, manifest, script1.game_id, script1.lineups);
  const clientResult1 = await recordGame(socketA, manifest, script1);
  const mirrorResult1 = await mirror1.done;
  console.log(`client A applied ${clientResult1.accepted_ops.length} ops, mirror B received ${mirrorResult1.received_ops}`);

  console.log("=== game_2: projection subscribed live ===");
  const mirror2 = mirrorGame(socketB, manifest, script2.game_id, script2.lineups);
  const projectionPromise = projectGames(socketP, manifest, [
    { gameId: script1.game_id, lineups: script1.lineups }, // backlog catch-up
    { gameId: script2.game_id, lineups: script2.lineups }, // live (joins now, game_2 not yet recorded)
  ]);
  // brief tick so the projection's game_2 join lands before recording starts
  await new Promise((r) => setTimeout(r, 300));
  const clientResult2 = await recordGame(socketA, manifest, script2);
  const mirrorResult2 = await mirror2.done;
  const projection = await projectionPromise;
  console.log(`mirror B received ${mirrorResult2.received_ops} ops; projection consumed both games`);

  const report = newReport();

  console.log("\n=== gate 1: scripted sequences ran end to end ===");
  gate(report, "game_1 finished", String(clientResult1.finished), "true");
  gate(report, "game_2 finished", String(clientResult2.finished), "true");
  gate(report, "game_1 rejected re-entry count", String(clientResult1.rejected.length), "1");
  gate(
    report,
    "disqualification prompt after 5th foul",
    String(
      clientResult1.prompts.some((p) =>
        p.prompts.some((x) => x.type === "substitute-required" && x.player_id === "away-2")
      )
    ),
    "true"
  );
  gate(report, "away-2 fouls_personal", String(clientResult1.vectors["away-2"]["fouls_personal"]), "5");

  console.log("=== gate 2: A × B convergence (broadcast path), byte-for-byte ===");
  gateVectorMaps(report, "game_1 vectors A×B", clientResult1.vectors, mirrorResult1.vectors);
  gateDerivedMaps(report, "game_1 derived A×B", clientResult1.derived, mirrorResult1.derived);
  gateVectorMaps(report, "game_2 vectors A×B", clientResult2.vectors, mirrorResult2.vectors);
  gateDerivedMaps(report, "game_2 derived A×B", clientResult2.derived, mirrorResult2.derived);

  console.log("=== gate 3: A × projection per-game (backlog AND live paths) ===");
  gateVectorMaps(report, "game_1 vectors A×P", clientResult1.vectors, projection.per_game[script1.game_id].vectors);
  gateDerivedMaps(report, "game_1 derived A×P", clientResult1.derived, projection.per_game[script1.game_id].derived);
  gateVectorMaps(report, "game_2 vectors A×P", clientResult2.vectors, projection.per_game[script2.game_id].vectors);
  gateDerivedMaps(report, "game_2 derived A×P", clientResult2.derived, projection.per_game[script2.game_id].derived);

  console.log("=== gate 4: tournament aggregation — same formula over summed counters ===");
  const t = projection.tournament.player["home-1"];
  gate(
    report,
    "home-1 tournament counters (9 made / 12 attempts)",
    `${t.counters["field_goals_made"]}/${t.counters["field_goals_made"] + t.counters["field_goals_missed"]}`,
    "9/12"
  );
  gate(report, "home-1 fgp per-game (game_1, client A)", clientResult1.derived["home-1"]["field_goal_percentage"], "75.000");
  gate(report, "home-1 fgp per-game (game_2, client A)", clientResult2.derived["home-1"]["field_goal_percentage"], "75.000");
  gate(report, "home-1 fgp tournament (projection)", t.derived["field_goal_percentage"], "75.000");
  gate(report, "zero-attempt player fgp (ratio(a,0))", projection.tournament.player["home-3"].derived["field_goal_percentage"], "0.000");

  console.log("=== gate 5: expression-engine parity checks (§4.4) ===");
  gate(report, "ratio(7, 0)", toFixed3(ratio(fromInt(7), fromInt(0))), "0.000");
  gate(
    report,
    "half-up edge 40.0005 → 40.001",
    toFixed3(evaluate("ratio(a, b) * 100", countersEnv({ a: 80001, b: 200000 }))),
    "40.001"
  );

  console.log("\n" + report.lines.join("\n"));

  mkdirSync(`${root}out`, { recursive: true });
  writeFileSync(`${root}out/client_results.json`, JSON.stringify({ game_1: clientResult1, game_2: clientResult2 }, null, 2));
  writeFileSync(`${root}out/mirror_results.json`, JSON.stringify({ game_1: mirrorResult1, game_2: mirrorResult2 }, null, 2));
  writeFileSync(`${root}out/projection_results.json`, JSON.stringify(projection, null, 2));
  writeFileSync(`${root}out/gate_report.txt`, report.lines.join("\n") + "\n");

  socketA.disconnect();
  socketB.disconnect();
  socketP.disconnect();

  if (!report.passed) {
    console.error("\nGATES FAILED");
    process.exit(1);
  }
  console.log("\nALL GATES PASSED");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
