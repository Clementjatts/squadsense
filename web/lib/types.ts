// The shape of the snapshot the Python job writes. Keep this in sync with
// jobs/squadsense/snapshot.py. Prices are in tenths of a million (145 = £14.5m).

import type { PriceForecast } from "./prices";

export type Position = "GK" | "DEF" | "MID" | "FWD";

/** What the shared pitch (BroadcastPitch) needs from a player: your own players, or a rival's from FPL's picks. */
export type PitchPlayer = Pick<Player, "id" | "name" | "team" | "position" | "xp"> & { setPieces?: Player["setPieces"] };

export interface Player {
  id: number;
  name: string;
  team: string;
  teamId: number;
  position: Position;
  price: number;
  sellingPrice: number;
  ownership: number;
  chance: number | null;
  news: string;
  newsAdded?: string | null; // when FPL added the news (ISO time); missing in snapshots before 7 December 2026
  yellowCards: number;
  netTransfersToday: number;
  xp: Record<string, number>;
  windowXp: number;
  form: number[]; // points in each of his club's last six gameweeks, oldest first
  setPieces: SetPieces;
  fplXp: number | null; // FPL's own expected points for next week (ep_next)
  seasonPoints?: number; // FPL points so far this season; missing in snapshots saved before 5 December 2026
}

/** His place in his club's order for each set piece; 1 is first choice, null means not listed. */
export interface SetPieces {
  penalties: number | null;
  corners: number | null;
  freeKicks: number | null;
}

export interface Lineup {
  starters: number[];
  bench: number[];
  captain: number;
  vice_captain: number;
  expected_points: number;
}

// The multi-week transfer plan from the solver: one entry per gameweek.
export interface SolverWeek {
  gameweek: number;
  // value: five-week xP lost if only this move were undone; priceNote: tonight's likely price change, if it matters
  // sameWeekShare / anyWeekShare: share of noisy re-solves that made this move that week / in any week
  moves: { out: number; in: number; value: number; priceNote?: string | null; sameWeekShare?: number; anyWeekShare?: number }[];
  squad: number[]; // your own squad after this week's moves
  freeHitSquad: number[] | null; // the one-week squad in a Free Hit week
  hits: number;
  freeTransfers: number | null; // before this week's moves; null means unlimited
  bank: number; // after this week's moves
  captain: number;
  chip: ChipCode | null;
  xp: number; // lineup xP with the chip, captain counted twice (three times with Triple Captain)
}

export interface SolverPlan {
  weeks: SolverWeek[];
  totalHits: number;
  chips: Partial<Record<ChipCode, number>>;
  gain: number; // discounted xP after hits, compared with no moves and no chips
  finishedSearch: boolean; // false if the time limit came before the solver proved the plan
  normalTransfers: { weeks: SolverWeek[]; gain: number; totalHits: number }; // the best plan with no chips
  gapToBest: number; // how far your squad is from the best squad over the window
  normalShareOfGap: number; // share of that gap normal transfers close
  wildcardMargin: number;
  closeCallPoints: number;
  // How sure: the plan re-solved `runs` times with random noise on xP, and the
  // first-week moves those runs chose instead of the plan's.
  sensitivity?: { runs: number; firstWeekAlternatives: { out: number; in: number; share: number }[] };
  // The best one-week squad for each week Free Hit could be played (gameweek -> 15 ids).
  // Missing in plans made before 22 November 2026.
  freeHitSquads?: Record<string, number[]>;
}

export interface Suggestion {
  out: number;
  in: number;
  gain: number;
  bank_after: number;
  hit_cost: number;
  roll_value: number;
  net_gain: number;
  advice: "make" | "roll";
  priceNote: string | null; // set when tonight's price change makes it worth moving before 00:00
}

// One match in the Fixture Ticker. Difficulty runs from 1 (easiest) to 5
// (hardest), split into five equal groups across every match shown.
export interface TickerMatch {
  opponent: string;
  isHome: boolean;
  attackDifficulty: number;
  defenceDifficulty: number;
  // The numbers behind the colors and the kick-off (UTC). Snapshots made
  // before 12 December 2026 don't have them, so the page copes without.
  xg?: number;
  cleanSheet?: number;
  kickoff?: string | null;
}

export interface TickerTeam {
  id: number;
  name: string;
  matches: Record<string, TickerMatch[]>; // by gameweek; empty means a blank
  // Expected goals ("attack") or clean sheets ("defence"), keyed by window length.
  scores: { attack: Record<string, number>; defence: Record<string, number> };
}

export interface FixtureTicker {
  weeks: number[];
  windows: number[];
  teams: TickerTeam[];
}

// One player on the Lineups page. `start` is his chance of 60+ minutes in
// the coming gameweek after FPL's injury flag; `sub` his chance of a
// shorter appearance. Both come from the minutes predictor (minutes.py).
export interface LineupPlayer {
  id: number;
  name: string;
  position: Position;
  start: number;
  sub: number;
  news: string;
  mine: boolean;
}

// A usual starter with an FPL flag: `fitStart` is his chance if fit.
export interface LineupDoubt {
  id: number;
  name: string;
  position: Position;
  start: number;
  fitStart: number;
  news: string;
  mine: boolean;
}

// One club's predicted eleven (keeper first), the likeliest outfield
// replacements and its doubts. `settled` is the eleven's average start chance.
export interface ClubLineup {
  teamId: number;
  name: string;
  shortName: string;
  formation: string;
  settled: number;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  doubts: LineupDoubt[];
}

// One row of Price Watch, from FPL's own predictor. Progress past +100 or
// -100 means a rise or fall is expected at the next change (00:00 UK).
export interface PriceWatchRow {
  id: number;
  name: string;
  team: string;
  position: Position;
  price: number;
  ownership: number;
  netTransfers: number; // this gameweek
  progress: number;
  projected: number | null; // FPL's projection for the next change
  likelihood: number; // -5 (falling) to 5 (rising)
  prediction: string;
  lockedUntil: string | null;
  changedThisWeek: number;
  inSquad: boolean;
  forecast?: PriceForecast | null; // our own forecast (price_forecast.py); missing in older snapshots
}

// Our own forecast as a whole: shown once a week of history exists, and
// "live" once the backtest says it beats FPL's bands.
export interface PriceForecastSummary {
  ready: boolean;
  live: boolean;
  historyDays: number;
  madeAt: string;
}

export interface PriceWatch {
  calibrating: boolean;
  forecast?: PriceForecastSummary | null;
  atRisk: number[];
  rising: number[];
  players: PriceWatchRow[];
}

// Everything the player panel shows for one player. Loaded on demand from
// /api/players/[id], not sent with every page.
export interface PlayerDetail {
  id: number;
  name: string;
  fullName: string;
  team: string;
  teamName: string;
  position: Position;
  positionName: string;
  price: number;
  sellingPrice: number | null; // only for players in your squad
  ownership: number;
  chance: number | null;
  news: string;
  yellowCards: number;
  penaltyOrder: number | null;
  fplXp: number | null; // FPL's own expected points for next week
  season: SeasonTotals;
  pastSeasons: { season: string; points: number; minutes: number; xg: number; xa: number }[]; // newest first
  nextGameweek: number;
  xpNext: number;
  minutesPerMatch: number;
  xgPer90: number;
  xaPer90: number;
  recent: { gameweek: number; points: number; xg: number; xa: number; minutes: number }[];
  fixtures: { gameweek: number; opponent: string; isHome: boolean; difficulty: number }[];
  priceProgress: number;
  pricePrediction: string;
}

// A player's totals so far this season.
export interface SeasonTotals {
  points: number;
  minutes: number;
  starts: number;
  goals: number;
  assists: number;
  xg: number;
  xa: number;
  cleanSheets: number;
  bonus: number;
  defensiveContribution: number;
  saves: number;
}

// One chip's card on the Chip Planner. gain is extra expected points.
export type ChipCode = "bboost" | "3xc" | "freehit" | "wildcard";

// The one chip strategy's decision for a chip (jobs/squadsense/strategy.py). Every page shows this.
export interface ChipDecision {
  action: "play" | "save" | "none";
  week: number | null; // the week it's played (play) or saved for (save)
  gain: number | null; // xP it adds that week, measured against normal transfers
  playNow: boolean;
  closeCall: boolean; // within a couple of points of saving it: your call
  keepValue: number | null; // the value of saving it, as the plan counted it
  laterWeek: number | null; // its best week after the five-week window
  laterGain: number | null;
}

export interface ChipCard {
  chip: ChipCode;
  label: string;
  status: "available" | "used";
  usedIn: number | null;
  decision: ChipDecision | null; // null once used
  source: "plan" | "estimate"; // "estimate" when there's no transfer plan to decide with
  reason: string;
  // allBenchPlay (Bench Boost), haulChance/blankChance/captainId (Triple Captain), changes (Wildcard)
  risk: { allBenchPlay?: number; haulChance?: number; blankChance?: number; captainId?: number; changes?: number };
  quality: "near" | "far" | null; // "far" weeks lean on fixtures more than form
  byWeek: { gameweek: number; gain: number }[]; // value in each week, against normal transfers
}

export interface RivalChips {
  id: number;
  name: string;
  rivals: number;
  holding: Record<ChipCode, number>; // how many rivals still have each chip
  rows: { entry: number; teamName: string; rank: number; total: number; chipsLeft: ChipCode[] }[];
}

export interface FixtureWarnings {
  unscheduled: string[]; // postponed matches with no gameweek yet
  provisional: { gameweek: number; match: string }[];
  weeks: { gameweek: number; blanks: string[]; doubles: string[] }[];
}

export interface ChipPlan {
  currentWeek: number;
  halfStart: number;
  halfStop: number;
  halfDeadline: string;
  weeksLeft: number;
  chipsLeft: number;
  cards: ChipCard[];
  source: "plan" | "estimate";
  timeline: { gameweek: number; used: string[]; recommended: string[]; saved: string[]; quality: "near" | "far" | null }[];
  fixtureWarnings: FixtureWarnings;
  rivals: RivalChips[];
}

// The season roadmap (jobs/squadsense/roadmap.py): chip weeks and squad
// targets from the coming week to GW38. Inside the five-week plan its chips
// are the plan's own; after it they are pencilled in by the roadmap.
export interface RoadmapChipMark {
  chip: ChipCode;
  source: "played" | "plan" | "roadmap";
  gain: number | null;
}

export interface RoadmapWeek {
  gameweek: number;
  half: 1 | 2;
  quality: "near" | "far";
  blanks: string[];
  doubles: string[];
  chips: RoadmapChipMark[];
}

export interface RoadmapPick {
  chip: ChipCode;
  label: string;
  week: number;
  gain: number | null;
  reason: string;
  source: "plan" | "roadmap";
  nextBest: { week: number; gain: number } | null; // the chip's best other week in the half
}

export interface RoadmapHalf {
  start: number;
  stop: number;
  chipsLeft: number;
  picks: RoadmapPick[];
}

export interface RoadmapPlayer {
  id: number;
  name: string;
  club: string;
  position: number;
  price: number;
  xp: number; // summed over the window
}

export interface RoadmapWindow {
  weeks: [number, number];
  target: number[];
  out: RoadmapPlayer[]; // in today's squad, not in the target
  in: RoadmapPlayer[]; // in the target, not in today's squad
  targetXp: number;
  projectedXp: number; // the squad you're likely to have, one transfer a week toward the target
  todayXp: number;
  topClubs: string[];
}

export interface Roadmap {
  weeks: RoadmapWeek[];
  halves: RoadmapHalf[];
  windows: RoadmapWindow[];
}

export interface Snapshot {
  generatedAt: string;
  modelVersion: string;
  team: { id: number; name: string; manager: string };
  gameweek: number;
  deadline: string;
  weeks: number[];
  bank: number;
  // null means unlimited: a team's first gameweek, before its first deadline.
  freeTransfers: number | null;
  squadValue: number;
  estimatedFromPublicData: boolean;
  squad: number[];
  // "model" when the real squad isn't public yet and the model picked one.
  squadSource: "fpl" | "model";
  players: Record<string, Player>;
  lineups: Record<string, Lineup>; // your own squad's best eleven per week, before any planned moves
  // The coming week's eleven as the plan plays it (Free Hit squad or squad after its moves).
  // The alerts, the review and the Leagues exposure card use it. Missing before 5 December 2026.
  plannedLineup?: Lineup;
  // From the plan's eleven, best first.
  // haulChance: chance of 10+ points of his own; blankChance: 2 or fewer. Both from a simulation.
  // The plan's coming-week eleven's 10th to 90th percentile points (jobs/squadsense/team_range.py),
  // with the eleven, captain and chip it was worked out for. Missing in snapshots before 11 December 2026.
  projectionRange?: { week: number; starters: number[]; captain: number; chip: ChipCode | null; expected: number; low: number; high: number } | null;
  captainOptions: { playerId: number; xp: number; safety: string; chance60: number; haulChance: number; blankChance: number }[];
  suggestions: Suggestion[];
  solverPlan: SolverPlan | null; // null for a squad the model picked
  leagues: League[];
  review: GameweekReview | null;
  changes?: { at: string; changes: string[] }[]; // the "What changed" feed, newest first
  // Whether the plan brief email went out for this gameweek, and what moved in the plan since. Missing before 7 December 2026.
  briefCheck?: { saved: boolean; changes: string[] };
  ruleChanges?: string[]; // FPL rules that differ from the typed-in ones in jobs/squadsense/rules.py
  // Moves marked "Done on FPL" that this snapshot's squad already includes, and
  // marks from the last deadline that FPL's real squad didn't have.
  madeMoves?: { gameweek: number; out: number; in: number; priceIn: number }[];
  madeMoveMismatches?: { gameweek: number; out: number; in: number; priceIn: number }[];

  flags: { playerId: number; kind: "injury" | "suspension" | "rotation"; message: string }[];
  doubles: Record<string, string[]>;
  fixtureTicker: FixtureTicker;
  // Missing from snapshots made before December 2026's minutes predictor.
  predictedLineups?: ClubLineup[];
  priceWatch: PriceWatch;
  chipPlan: ChipPlan;
  roadmap?: Roadmap | null; // missing in snapshots made before the roadmap existed
  chipsUsed: { name: string; gameweek: number }[];
}

// Mini-leagues. Shares are the fraction of rivals (not counting you) who own or captain him.
export interface LeaguePlayerLine {
  playerId: number;
  share: number;
  captainShare: number;
  xp: number; // next gameweek
}

// "This week's exposure": rivals' last lineups against your planned team.
export interface LeagueExposure {
  picksWeek: number; // the gameweek of the rivals' lineups (their new ones are hidden until the deadline)
  groups: ExposureGroup[]; // "Everyone" in a small league; "Top 10" and "Around you" in a big one
}

export interface ExposureGroup {
  key: "all" | "top" | "around";
  label: string;
  rivals: number;
  swing: number; // points your planned team is expected to gain (+) or lose (-) against the average rival
  costing: ExposureLine[]; // rivals own him more than you, biggest expected loss first
  gaining: ExposureLine[]; // you own him more than rivals, biggest expected gain first
}

export interface ExposureLine {
  playerId: number;
  owned: number; // share of rivals who own him, 0 to 1
  captained: number; // share of rivals who captain him
  eo: number; // effective ownership: 1.4 means 140% (captains twice, bench not at all)
  mine: number; // your planned multiplier: 0, 1 starting, 2 captain
  xp: number; // his xP for the coming week
  swing: number; // (mine - eo) x xp
}

export interface LeagueRow {
  entry: number;
  teamName: string;
  manager: string;
  rank: number; // tied teams share a rank, so ranks can skip (11, 11, 13)
  position?: number; // FPL's rank_sort: counts on without gaps; missing before 22 November 2026
  lastRank: number;
  total: number;
  eventPoints: number;
  chip: string | null;
  captain: number | null;
  chipsLeft: ChipCode[] | null;
}

// "full": every rival's picks were read (leagues of up to 100 teams).
// "table": a bigger league with only its top 50 and the 50 around you; its
// exposure and captains come from a sample of rivals.
export interface League {
  id: number;
  name: string;
  kind?: "full" | "table"; // missing in snapshots saved before 22 November 2026
  size: number; // teams in the whole league, not just the rows in `table`
  rivalsWithPicks: number;
  myRank: number | null;
  myLastRank: number | null;
  table: LeagueRow[];
  mySquad: LeaguePlayerLine[];
  topCaptains: LeaguePlayerLine[];
  exposure?: LeagueExposure; // missing in snapshots saved before 26 November 2026
  // Whose picks the lists come from: every rival, or a big league's
  // top 10 and the 10 either side of you. Missing in older snapshots.
  picksFrom?: "all" | "sample";
  standing?: LeagueStanding | null; // null when you aren't in the table
}

// Where you stand in a league: points behind the leader and the gaps to your neighbours.
export interface LeagueStanding {
  leaderGap: number;
  above: { teamName: string; gap: number } | null;
  below: { teamName: string; gap: number } | null;
}

// One player in your reviewed week. `minutes` and `reason` are missing in
// snapshots saved before 5 December 2026, and null when the week's stats
// weren't saved; `reason` is also null without an xP to compare with.
export interface ReviewLine {
  playerId: number;
  points: number;
  xp: number | null;
  minutes?: number | null;
  reason?: "didn't play" | "under 60 minutes" | "below xP" | "at or above xP" | null;
}

// One transfer scored on real points: the player bought against the player
// sold in its week (`weekNet`) and over every week he was kept (`sinceNet`).
export interface TransferLine {
  gameweek: number;
  in: number;
  out: number;
  weekNet: number | null;
  sinceNet: number;
  weeks: number;
  freeHit: boolean;
}

// The plan's first week against what you did. `pointsGap` is what following
// the plan's moves, hits and captain would have added (negative when your
// own choices did better). Chips are named, not scored.
export interface PlanCheck {
  planMoves: { out: number; in: number }[];
  followedMoves: boolean;
  planMovesNet: number;
  yourMovesNet: number;
  planCaptain: { playerId: number; points: number } | null;
  captainGap: number;
  planChip: string | null;
  chip: string | null;
  pointsGap: number;
}

// The automatic subs FPL made, and the points the best order of the three
// outfield bench players would have added. Null in a Bench Boost week.
export interface BenchCheck {
  autoSubs: { in: number; out: number; points: number }[];
  yourOrder: number[];
  bestOrder: number[];
  lostToOrder: number;
}

// The model's xP against real points across every player: by xP band, and
// by position for players it gave 2 xP or more.
export interface ModelBand {
  label: string;
  count: number;
  xp: number;
  points: number;
}

export interface ModelCheck {
  weeks: number[];
  playerWeeks: number;
  bands: ModelBand[];
  positions: (Omit<ModelBand, "label"> & { position: string })[];
  // Average miss per player-week for our xP, FPL's own xP and a half-and-half
  // blend, over the player-weeks that have both. Missing before 5 December 2026,
  // null until a week saved with FPL's xP has finished.
  versusFpl?: { count: number; ours: number; fpl: number; blend: number } | null;
}

// The review of the last finished gameweek. `team` is null if your team hadn't started yet.
export interface GameweekReview {
  gameweek: number;
  average: number | null;
  highest: number | null;
  mostCaptained: { playerId: number; points: number } | null;
  topPlayers: { playerId: number; points: number }[];
  team: {
    points: number;
    transferCost: number;
    benchPoints: number;
    overallRank: number;
    previousRank: number | null;
    chip: string | null;
    captain: { playerId: number; points: number };
    bestCaptain: { playerId: number; points: number };
    predictedTotal: number | null;
    starters: ReviewLine[];
    // Missing in snapshots saved before 25 November 2026.
    viceCaptain?: number | null;
    bench?: ReviewLine[];
    // Missing in snapshots saved before 5 December 2026.
    modelCaptain?: { playerId: number; points: number } | null;
    transfers?: TransferLine[];
    planCheck?: PlanCheck | null;
    benchCheck?: BenchCheck | null;
  } | null;
  season?: SeasonReview | null; // missing in snapshots saved before 22 November 2026
  modelCheck?: ModelCheck | null; // missing in snapshots saved before 5 December 2026
}

// One finished week of your season. `points` are after hits. `captainLost`
// is the captain points you'd have gained with the best pick in your
// eleven (0 when you picked him), or null when your picks weren't read.
export interface SeasonWeek {
  gameweek: number;
  points: number;
  average: number | null;
  overallRank: number;
  benchPoints: number;
  transferCost: number;
  predicted: number | null; // the forecast total saved before the deadline
  captainLost: number | null;
  // Missing in snapshots saved before 5 December 2026. `transferNet` is the
  // points that week's transfers gained against the players sold;
  // `followedPlan` is null when no plan was saved for the week.
  transferNet?: number;
  followedPlan?: boolean | null;
}

export interface SeasonReview {
  weeks: SeasonWeek[];
  totals: {
    weeks: number;
    points: number;
    benchPoints: number;
    transferCost: number;
    aboveAverage: number;
    captainWeeks: number;
    captainRight: number;
    captainLost: number;
    forecastWeeks: number;
    forecastPredicted: number;
    forecastActual: number;
    transferNet?: number; // missing in snapshots saved before 5 December 2026
    planWeeks?: number;
    planFollowed?: number;
  };
}

// Every team's picks for the gameweek being played, for the Live page.
export interface LivePick {
  element: number;
  position: number; // 1-11 start, 12-15 bench in order
  multiplier: number;
  is_captain: boolean;
  is_vice_captain: boolean;
}

export interface LiveTeamPicks {
  picks: LivePick[];
  active_chip: string | null;
  hits: number; // points spent on extra transfers this week
}

export interface LivePicks {
  gameweek: number;
  elements: Record<string, [number, number, string?]>; // player id -> [club id, position 1-4, short name (missing before 22 November 2026)]
  mine: LiveTeamPicks | null;
  leagues: LiveLeaguePicks[];
}

/** One league for the Live page. A big league ("sample") sends only its leaders and the teams around you. */
export interface LiveLeaguePicks {
  id: number;
  name: string;
  kind?: "full" | "sample"; // missing before 26 November 2026, when only small leagues were sent
  size?: number; // teams in the whole league
  teams: LiveLeagueTeam[];
}

export interface LiveLeagueTeam {
  entry: number;
  teamName: string;
  totalBefore: number;
  picks: LivePick[];
  chip: string | null;
  rank?: number; // league rank before this week
  groups?: ("top" | "around")[]; // big leagues only: the leaders, the teams around you, or both
}
