/**
 * Projection service: consumes the op stream of every game (catch-up backlog
 * and/or live broadcasts — same code path as the mirror client), projects
 * per-game counter vectors, then aggregates: sums additive counters across
 * games and evaluates the SAME manifest formulas over the totals (F1).
 *
 * Runs the exact engine code recording clients ship — user decision: clients
 * and projection share the projection implementation.
 */

import { Socket } from "phoenix";
import { Manifest, Counters, sumAdditive, evaluateDerived } from "./engine";
import { Lineups } from "./runtime";
import { mirrorGame, MirrorResult } from "./mirror_client";

export interface ProjectionResult {
  per_game: Record<string, MirrorResult>;
  tournament: {
    player: Record<string, { counters: Counters; derived: Record<string, string> }>;
  };
}

export async function projectGames(
  socket: Socket,
  manifest: Manifest,
  games: { gameId: string; lineups: Lineups }[]
): Promise<ProjectionResult> {
  const per_game: Record<string, MirrorResult> = {};
  for (const { gameId, lineups } of games) {
    // Same stream-consumption code as the mirror client, by design.
    per_game[gameId] = await mirrorGame(socket, manifest, gameId, lineups).done;
  }

  const playerIds = Object.keys(per_game[games[0].gameId].vectors);
  const tournamentPlayers: ProjectionResult["tournament"]["player"] = {};
  for (const playerId of playerIds) {
    const vectors = games.map(({ gameId }) => per_game[gameId].vectors[playerId]);
    const counters = sumAdditive(manifest.aggregation.player, vectors);
    const derived = evaluateDerived(manifest.aggregation.player, counters);
    tournamentPlayers[playerId] = { counters, derived };
  }

  return { per_game, tournament: { player: tournamentPlayers } };
}
