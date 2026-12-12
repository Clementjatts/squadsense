// GET /api/live: live points for your team and every team in your
// mini-leagues, for the gameweek being played. A big league only has its
// sample, so it comes as two groups (its leaders and the teams around you),
// each with its own live table and effective ownership. FPL's live data is cached
// for a minute, so however many tabs are open we ask FPL at most twice a
// minute (live points plus fixtures).

import { NextResponse } from "next/server";
import { leagueGroups, leagueOwnership, playerLivePoints, teamLivePoints, type LiveElement, type LiveFixture } from "@/lib/live";
import { livePitch } from "@/lib/livePitch";
import { getLivePicks, getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

const FPL_API = "https://fantasy.premierleague.com/api";
const CACHE_SECONDS = 60;
const BOOTSTRAP_CACHE_SECONDS = 300; // the average and highest score change a few times a day at most
const OWNERSHIP_SHOWN = 8; // players listed per league, biggest exposure first

// Fetches one FPL endpoint through Next's cache. Throws with the status on failure.
async function fetchFpl<T>(path: string, cacheSeconds = CACHE_SECONDS): Promise<T> {
  const response = await fetch(`${FPL_API}/${path}`, { next: { revalidate: cacheSeconds } });
  if (!response.ok) throw new Error(`FPL ${path} returned HTTP ${response.status}`);
  return (await response.json()) as T;
}

// FPL's average and highest score for the week, from bootstrap-static's
// events. FPL fills them in as it updates its ranks during the week, so
// they are 0 (shown as missing) until its first update. A failure here
// only loses these two numbers, so it is logged and the page carries on.
async function fplWeekScores(week: number): Promise<{ average: number; highest: number } | null> {
  try {
    const bootstrap = await fetchFpl<{ events: { id: number; average_entry_score: number; highest_score: number | null }[] }>("bootstrap-static/", BOOTSTRAP_CACHE_SECONDS);
    const event = bootstrap.events.find((candidate) => candidate.id === week);
    if (!event || !event.average_entry_score) return null;
    return { average: event.average_entry_score, highest: event.highest_score ?? 0 };
  } catch (error) {
    console.error("Live: couldn't read FPL's average score:", (error as Error).message);
    return null;
  }
}

// Short names from the snapshot, for older live picks tables that have none.
function playerNames(players: Record<string, { name: string }>): Record<string, string> {
  return Object.fromEntries(Object.entries(players).map(([id, player]) => [id, player.name]));
}

export async function GET() {
  const livePicks = await getLivePicks();
  if (!livePicks) {
    return NextResponse.json({ error: "No live picks yet. Run the sync job after the deadline." }, { status: 404 });
  }
  const week = livePicks.gameweek;
  let live: { elements: LiveElement[] };
  let fixtures: LiveFixture[];
  const weekScores = fplWeekScores(week);
  try {
    [live, fixtures] = await Promise.all([
      fetchFpl<{ elements: LiveElement[] }>(`event/${week}/live/`),
      fetchFpl<LiveFixture[]>(`fixtures/?event=${week}`),
    ]);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 502 });
  }

  const players = playerLivePoints(live.elements, fixtures, livePicks.elements);
  const mine = livePicks.mine ? teamLivePoints(livePicks.mine, players, livePicks.elements) : null;
  const { snapshot } = await getSnapshot();
  const clubNames = new Map(snapshot.fixtureTicker.teams.map((team) => [team.id, team.name]));

  return NextResponse.json({
    gameweek: week,
    fetchedAt: new Date().toISOString(),
    myEntry: snapshot.team.id,
    fplWeek: await weekScores,
    mine: mine && {
      ...mine,
      hits: livePicks.mine?.hits ?? 0,
      lineup: mine.lineup.map((line) => ({ ...line, ...players.get(line.element) })),
      // All 15 players for the pitch, with the automatic subs already swapped in.
      pitch: livePitch(livePicks.mine!, mine, players, livePicks.elements, clubNames, playerNames(snapshot.players)),
    },
    leagues: livePicks.leagues.map((league) => ({
      id: league.id,
      name: league.name,
      kind: league.kind ?? "full",
      size: league.size ?? league.teams.length,
      groups: leagueGroups(league).map((group) => {
        const results = group.teams.map((team) => ({
          team,
          result: team.picks.length > 0 ? teamLivePoints({ picks: team.picks, active_chip: team.chip }, players, livePicks.elements) : null,
        }));
        const rivals = results.filter(({ team, result }) => team.entry !== snapshot.team.id && result !== null).map(({ result }) => result!);
        return {
          key: group.key,
          label: group.label,
          rows: results
            .map(({ team, result }) => {
              // totalBefore already has this week's hits taken off, so add the score before hits.
              const livePoints = result?.points ?? 0;
              return { entry: team.entry, teamName: team.teamName, before: team.totalBefore, live: livePoints, total: team.totalBefore + livePoints, chip: team.chip, playersLeft: result?.playersLeft ?? 0 };
            })
            .sort((a, b) => b.total - a.total),
          ownership: leagueOwnership(rivals, mine, players, OWNERSHIP_SHOWN).map((line) => ({
            ...line,
            // The sync stores every player's short name; older snapshots only have the players they mention.
            name: livePicks.elements[String(line.element)]?.[2] ?? snapshot.players[String(line.element)]?.name ?? `#${line.element}`,
          })),
        };
      }),
    })),
    fixtures: fixtures.map((fixture) => ({
      id: fixture.id,
      home: clubNames.get(fixture.team_h) ?? String(fixture.team_h),
      away: clubNames.get(fixture.team_a) ?? String(fixture.team_a),
      homeScore: fixture.team_h_score,
      awayScore: fixture.team_a_score,
      minutes: fixture.minutes,
      kickoff: fixture.kickoff_time ?? null,
      status: fixture.finished || fixture.finished_provisional ? "done" : fixture.started ? "playing" : "waiting",
    })),
  });
}
