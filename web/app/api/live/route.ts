// GET /api/live: live points for your team in the gameweek being played,
// and against the overall top 1k and 5k: each tier's live average and the
// players whose ownership differs most from yours. Also the week across
// FPL so far: the average, highest, most captained and top scorers. FPL's live data is cached
// for a minute, so however many tabs are open we ask FPL at most twice a
// minute (live points plus fixtures).

import { NextResponse } from "next/server";
import { playerLivePoints, teamLivePoints, type LiveElement, type LiveFixture } from "@/lib/live";
import { livePitch } from "@/lib/livePitch";
import { getLivePicks, getSnapshot } from "@/lib/snapshot";
import { topScorersSoFar } from "@/lib/gameweekView";
import { topLiveAverage, topOwnership } from "@/lib/topManagers";

export const dynamic = "force-dynamic";

const FPL_API = "https://fantasy.premierleague.com/api";
const CACHE_SECONDS = 60;
const BOOTSTRAP_CACHE_SECONDS = 300; // the average and highest score change a few times a day at most
const OWNERSHIP_SHOWN = 8; // players listed per tier, biggest difference first
const TOP_SCORERS_SHOWN = 8; // the same length as the review's top scorers

// Fetches one FPL endpoint through Next's cache. Throws with the status on failure.
async function fetchFpl<T>(path: string, cacheSeconds = CACHE_SECONDS): Promise<T> {
  const response = await fetch(`${FPL_API}/${path}`, { next: { revalidate: cacheSeconds } });
  if (!response.ok) throw new Error(`FPL ${path} returned HTTP ${response.status}`);
  return (await response.json()) as T;
}

// FPL's average, highest score and most captained player for the week,
// from bootstrap-static's events. FPL fills in the scores as it updates its
// ranks during the week, so they are 0 (shown as missing) until its first
// update. A failure here only loses these figures, so it is logged and the
// page carries on.
interface FplWeek { average: number; highest: number; mostCaptained: number | null }
async function fplWeekFigures(week: number): Promise<FplWeek | null> {
  try {
    const bootstrap = await fetchFpl<{ events: { id: number; average_entry_score: number; highest_score: number | null; most_captained: number | null }[] }>("bootstrap-static/", BOOTSTRAP_CACHE_SECONDS);
    const event = bootstrap.events.find((candidate) => candidate.id === week);
    if (!event) return null;
    return { average: event.average_entry_score, highest: event.highest_score ?? 0, mostCaptained: event.most_captained ?? null };
  } catch (error) {
    console.error("Live: couldn't read FPL's figures for the week:", (error as Error).message);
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
  const weekFigures = fplWeekFigures(week);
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
  const livePoints = (element: number) => players.get(element)?.points ?? 0;
  const myMultipliers = new Map((mine?.lineup ?? []).map((line) => [line.element, line.multiplier]));
  const clubNames = new Map(snapshot.fixtureTicker.teams.map((team) => [team.id, team.name]));
  const nameOf = (element: number) => livePicks.elements[String(element)]?.[2] ?? snapshot.players[String(element)]?.name ?? `#${element}`;
  const figures = await weekFigures;

  return NextResponse.json({
    gameweek: week,
    fetchedAt: new Date().toISOString(),
    myEntry: snapshot.team.id,
    fplWeek: figures && figures.average ? { average: figures.average, highest: figures.highest } : null,
    // The week across FPL so far, for the Gameweek page's live view.
    acrossFpl: {
      mostCaptained: figures?.mostCaptained ? { id: figures.mostCaptained, name: nameOf(figures.mostCaptained) } : null,
      topPlayers: topScorersSoFar(players, TOP_SCORERS_SHOWN).map((line) => ({
        ...line,
        name: nameOf(line.id),
        team: clubNames.get(livePicks.elements[String(line.id)]?.[0] ?? -1) ?? "",
      })),
    },
    mine: mine && {
      ...mine,
      hits: livePicks.mine?.hits ?? 0,
      lineup: mine.lineup.map((line) => ({ ...line, ...players.get(line.element) })),
      // All 15 players for the pitch, with the automatic subs already swapped in.
      pitch: livePitch(livePicks.mine!, mine, players, livePicks.elements, clubNames, playerNames(snapshot.players)),
    },
    // Each tier's live average from its ownership at the deadline, and the players
    // whose ownership differs most from your lineup after automatic subs.
    top: (livePicks.top ?? []).map((tier) => ({
      key: tier.key,
      label: tier.label,
      teams: tier.teams,
      average: topLiveAverage(tier.eo, livePoints, tier.hits),
      ownership: topOwnership(tier.eo, myMultipliers, livePoints, OWNERSHIP_SHOWN).map((line) => ({
        ...line,
        name: nameOf(line.element),
      })),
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
