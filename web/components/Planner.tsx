"use client";

// The interactive Transfer Planner. Click a player on the pitch or bench,
// pick a replacement from the table, and every number updates straight away.
// Nothing here talks to FPL: it's a sandbox for testing ideas. Phones hide
// the pitch and use the "Pick who to sell" list (SellList) instead.

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatedNumber } from "./AnimatedNumber";
import { ApplyToFpl } from "./ApplyToFpl";
import { BroadcastPitch } from "./BroadcastPitch";
import { LineupEditor } from "./LineupEditor";
import { usePlannerDrafts } from "./PlannerDrafts";
import { SegmentedControl } from "./SegmentedControl";
import { SellList } from "./SellList";
import { PlayersDrawer, type DrawerView } from "./PlayersDrawer";
import { WeekMovesCard } from "./WeekMovesCard";
import { formatFreeTransfers, formatGain, formatPrice, formatXp } from "@/lib/format";
import {
  planScore, plannerRequest, setArmband, simulatePlan, swapInLineup,
  type FreeHitSquads, type LineupChoice, type PlannedCaptains, type PlannedChips, type PlannedLineups, type PlannedMove, type PlannerChip, type WeekPlan,
} from "@/lib/planning";
import { pitchNote } from "@/lib/dashboard";
import { freeHitSquadsFrom } from "@/lib/plannedWeek";
import { DRAFT_VERSION, newerPlan, planChangedSince, planWildcardMoves, recommendedDraft, type PlannerDraft } from "@/lib/drafts";
import type { Player, SolverPlan, Snapshot, Suggestion } from "@/lib/types";

// The same width the phone CSS uses, so the scrolling below only happens on phones.
const PHONE_QUERY = "(max-width: 560px)";

// Scrolls a card to the top of the screen on phones, where it may be far
// from what was just tapped. On wider screens everything is already in view.
function scrollIntoViewOnPhone(element: HTMLElement | null) {
  if (element && window.matchMedia(PHONE_QUERY).matches) element.scrollIntoView({ behavior: "smooth", block: "start" });
}

const PLANNER_CHIP_LABELS: Record<PlannerChip, string> = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard" };
// FPL's own short names, for the gameweek tiles on phones where the full name doesn't fit.
const PLANNER_CHIP_SHORT: Record<PlannerChip, string> = { bboost: "BB", "3xc": "TC", freehit: "FH", wildcard: "WC" };

// Chips you can still try in the sandbox: available this half, in weeks up to the half's last one.
// Free Hit needs a one-week squad, so it's only offered in weeks the plan built one for.
function plannerChipsFor(snapshot: Snapshot, week: number, freeHitSquads: FreeHitSquads): PlannerChip[] {
  if (week > snapshot.chipPlan.halfStop) return [];
  return snapshot.chipPlan.cards
    .filter((card) => card.status === "available")
    .map((card) => card.chip)
    .filter((chip) => chip !== "freehit" || freeHitSquads[week] !== undefined)
    .filter((chip) => !((chip === "wildcard" || chip === "freehit") && snapshot.freeTransfers === null && week === snapshot.weeks[0]));
}

// For applying a Free Hit to FPL: swap your squad for the one-week squad, pairing players by position.
function freeHitMoves(squad: number[], freeHitSquad: number[], players: Record<string, Player>): { outId: number; inId: number }[] {
  const incoming = freeHitSquad.filter((id) => !squad.includes(id));
  return squad
    .filter((id) => !freeHitSquad.includes(id))
    .map((outId) => {
      const index = incoming.findIndex((inId) => players[String(inId)]?.position === players[String(outId)]?.position);
      const [inId] = incoming.splice(index, 1);
      return { outId, inId };
    });
}

// `markedOuts`: players already marked "Done on FPL" as sold in the coming week (their moves show as made).
export function Planner({ snapshot, markedOuts }: { snapshot: Snapshot; markedOuts: number[] }) {
  const { players, weeks } = snapshot;
  const [moves, setMoves] = useState<PlannedMove[]>([]);
  const [chips, setChips] = useState<PlannedChips>({});
  const [selectedWeek, setSelectedWeek] = useState(weeks[0]);
  const [swapOutId, setSwapOutId] = useState<number | null>(null);
  const [bringInId, setBringInId] = useState<number | null>(null); // a player to buy, waiting for you to pick who he replaces
  const [captains, setCaptains] = useState<PlannedCaptains>({});
  const [lineups, setLineups] = useState<PlannedLineups>({});
  const [pitchMode, setPitchMode] = useState<"transfers" | "lineup">("transfers");
  const [lineupPick, setLineupPick] = useState<number | null>(null); // player waiting for a swap or armband
  const [lineupMessage, setLineupMessage] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false); // the Players drawer is open to browse, with nobody picked
  const [bringInFromBrowse, setBringInFromBrowse] = useState(false); // the player waiting to come in was picked in the drawer's list
  const [drawerMinimized, setDrawerMinimized] = useState(false);
  const [planBase, setPlanBase] = useState<string | undefined>(undefined); // planKey of the plan these moves were copied from
  const sellListRef = useRef<HTMLElement>(null);

  // Links from the player panel (?buy=, ?sell= or ?captain=) start the
  // Planner with that player chosen. The address is then tidied, so a
  // reload starts fresh.
  useEffect(() => {
    const request = plannerRequest(window.location.search, snapshot);
    if (!request) return;
    if (request.kind === "sell") setSwapOutId(request.playerId);
    if (request.kind === "buy") setBringInId(request.playerId);
    if (request.kind === "captain") setCaptains({ [snapshot.weeks[0]]: request.playerId });
    window.history.replaceState(null, "", "/planner");
  }, [snapshot]);

  // Recalculate the whole plan whenever a move, chip, captain or lineup changes.
  const freeHitSquads = useMemo(() => freeHitSquadsFrom(snapshot), [snapshot]);
  const plans = useMemo(
    () => simulatePlan(snapshot, moves, chips, freeHitSquads, captains, lineups),
    [snapshot, moves, chips, freeHitSquads, captains, lineups],
  );
  const baselineScore = useMemo(() => planScore(simulatePlan(snapshot, [])), [snapshot]);

  // Saved drafts: your last plan comes back when the Planner opens, and every
  // change is saved. A player-panel link (?captain=...) wins over the saved
  // captain for that week, and moves already made here aren't replaced.
  // The draft keeps the planKey of the plan it was copied from, so it is
  // only "yours" once it differs from that plan (see isPlanCopy).
  const currentDraft = useMemo<PlannerDraft>(
    () => ({ moves, chips, captains, lineups, planKey: planBase, version: DRAFT_VERSION }),
    [moves, chips, captains, lineups, planBase],
  );
  const drafts = usePlannerDrafts({
    snapshot,
    current: currentDraft,
    onRestore: (draft) => {
      setMoves((planned) => (planned.length > 0 ? planned : draft.moves));
      setChips((planned) => ({ ...draft.chips, ...planned }));
      setCaptains((planned) => ({ ...draft.captains, ...planned }));
      setLineups((planned) => ({ ...draft.lineups, ...planned }));
      setPlanBase(draft.planKey);
    },
  });

  // Puts the snapshot's newest five-week plan in the Planner, replacing
  // everything planned so far (captains and lineups picked for the old
  // squad wouldn't fit the plan's).
  function loadPlan() {
    const planDraft = recommendedDraft(snapshot);
    setMoves(planDraft.moves);
    setChips(planDraft.chips);
    setCaptains({});
    setLineups({});
    setPlanBase(planDraft.planKey);
    setSwapOutId(null);
    setBringInId(null);
  }

  // New data can arrive while the page is open. If you're looking at an
  // unchanged copy of the old plan, switch to the new one straight away.
  useEffect(() => {
    const next = newerPlan(currentDraft, snapshot);
    if (!next) return;
    setMoves(next.moves);
    setChips(next.chips);
    setCaptains({});
    setLineups({});
    setPlanBase(next.planKey);
  }, [currentDraft, snapshot]);

  const totalScore = planScore(plans);
  const weekPlan = plans.find((plan) => plan.week === selectedWeek) ?? plans[0];
  const weekMoves = moves.filter((move) => move.week === selectedWeek);

  // Money available for a replacement before this week's moves are counted.
  const previousPlan = plans[plans.indexOf(weekPlan) - 1];
  const bankBeforeWeek = previousPlan ? previousPlan.bankAfter : snapshot.bank;

  function chooseWeek(week: number) {
    setSelectedWeek(week);
    closeDrawer();
    setLineupPick(null);
    setLineupMessage(null);
  }

  // Lineup editing. The first player picked waits; the second is swapped
  // with him (or, if it's the same player, the pick is dropped). A refused
  // swap explains why instead of changing anything.
  function pickForLineup(id: number) {
    setLineupMessage(null);
    if (lineupPick === null || lineupPick === id) {
      setLineupPick(lineupPick === id ? null : id);
      return;
    }
    saveLineup(swapInLineup(lineupOf(weekPlan), lineupPick, id, players, selectedWeek));
  }

  // Gives the picked player the captain's or vice-captain's armband.
  function giveArmband(role: "captain" | "vice") {
    if (lineupPick !== null) saveLineup(setArmband(lineupOf(weekPlan), lineupPick, role));
  }

  // Keeps a lineup for the selected week, or shows why it was refused (and
  // drops the pick, so the next click starts fresh). The lineup now decides
  // the captain, so an earlier "Make captain" choice for this week is dropped.
  function saveLineup(result: LineupChoice | string) {
    if (typeof result === "string") {
      setLineupMessage(result);
      setLineupPick(null);
      return;
    }
    setLineups({ ...lineups, [selectedWeek]: result });
    setCaptains({ ...captains, [selectedWeek]: undefined });
    setLineupPick(null);
  }

  // Sets the chips. Picking Wildcard in the week the plan plays it also
  // loads the plan's Wildcard transfers for that week, so the pitch shows
  // the new squad. Your own moves that week are replaced by the plan's.
  function chooseChips(next: PlannedChips) {
    setChips(next);
    const wildcardMoves = next[selectedWeek] === "wildcard" && chips[selectedWeek] !== "wildcard" ? planWildcardMoves(snapshot, selectedWeek) : null;
    if (wildcardMoves) setMoves([...moves.filter((move) => move.week !== selectedWeek), ...wildcardMoves]);
  }

  // Goes back to the model's best eleven and captain for the selected week.
  function resetLineup() {
    setLineups({ ...lineups, [selectedWeek]: undefined });
    setCaptains({ ...captains, [selectedWeek]: undefined });
    setLineupPick(null);
    setLineupMessage(null);
  }

  // Adds a move this week and closes the Players drawer that led to it.
  function addMove(outId: number, inId: number) {
    setMoves([...moves, { week: selectedWeek, outId, inId }]);
    closeDrawer();
  }

  // A pitch click (or Sell on a phone) opens the Players drawer on who
  // could replace him. A player waiting to come in is dropped.
  function pickPlayerToReplace(id: number) {
    setBringInId(null);
    setSwapOutId(id);
    setDrawerMinimized(false);
  }

  // "Bring in" in the drawer's list: the drawer now asks who he replaces,
  // with a way back to the list.
  function pickPlayerToBringIn(id: number) {
    setSwapOutId(null);
    setBringInId(id);
    setBringInFromBrowse(true);
  }

  // "Browse players": the drawer with nobody picked, ranked by season points.
  function openBrowse() {
    setSwapOutId(null);
    setBringInId(null);
    setBrowsing(true);
    setDrawerMinimized(false);
  }

  // Closes the drawer and forgets whoever was picked in it.
  function closeDrawer() {
    setSwapOutId(null);
    setBringInId(null);
    setBringInFromBrowse(false);
    setBrowsing(false);
    setDrawerMinimized(false);
  }

  // Removing a move also removes any later move that sold the player it
  // brought in, otherwise the later move would sell someone you don't own.
  function removeMove(target: PlannedMove) {
    setMoves(
      moves.filter(
        (move) => move !== target && !(move.week > target.week && move.outId === target.inId),
      ),
    );
  }

  // What the Players drawer shows, if anything: a player to replace wins,
  // then a player waiting to come in, then the plain list.
  const drawerView: DrawerView | null =
    swapOutId !== null ? { kind: "replace", outId: swapOutId }
    : bringInId !== null ? { kind: "bringIn", inId: bringInId, fromBrowse: bringInFromBrowse }
    : browsing ? { kind: "browse" }
    : null;
  const incomingIds = weekMoves.map((move) => move.inId);

  const totalHits = plans.reduce((sum, plan) => sum + plan.hitPoints, 0);

  return (
    <>
      {/* Top row: the five gameweeks of the plan beside its headline
          numbers. Both update as you add or undo moves. */}
      <div className="ds-grid pl-top">
        <section className="ds-card" aria-label="Plan by gameweek">
          <div className="ds-card-head">
            <h1 className="ds-title">
              Transfer planner <span className="ds-title-meta">GW{weeks[0]} to GW{weeks[weeks.length - 1]}</span>
            </h1>
            <span className="ds-head-note">
              {snapshot.squadSource === "model"
                ? "Model-picked squad until your picks go public. Nothing changes on FPL until you make it there."
                : "Test moves before you make them. Nothing changes on FPL until you make it there."}
            </span>
          </div>
          <div className="pl-weeks">
            {plans.map((plan) => (
              <button key={plan.week} type="button" className="week-card" aria-pressed={plan.week === selectedWeek} onClick={() => chooseWeek(plan.week)}>
                <span className="week-card-top">
                  <span className="week-card-gw">GW{plan.week}</span>
                  {plan.chip ? (
                    <span className="chip good" title={PLANNER_CHIP_LABELS[plan.chip]}>
                      <span className="week-chip-long">{PLANNER_CHIP_LABELS[plan.chip]}</span>
                      <span className="week-chip-short" aria-hidden="true">{PLANNER_CHIP_SHORT[plan.chip]}</span>
                    </span>
                  ) : (
                    snapshot.doubles[String(plan.week)]?.length > 0 && <span className="chip good">Double</span>
                  )}
                </span>
                <span className="week-card-xp">
                  <AnimatedNumber value={plan.expectedPoints} format={formatXp} />
                  <span className="week-card-unit">xP</span>
                </span>
                <span className="week-card-meta">
                  {plan.transfersMade === 0 ? "No transfers" : `${plan.transfersMade} transfer${plan.transfersMade > 1 ? "s" : ""}`} · Free{" "}
                  {formatFreeTransfers(plan.freeTransfersBefore)}
                  {plan.hitPoints > 0 && <b className="bc-warn"> · -{plan.hitPoints}</b>}
                </span>
              </button>
            ))}
          </div>
        </section>
        <section className="ds-card" aria-label="Plan totals">
          <div className="ds-card-head">
            <h2 className="ds-title">This plan</h2>
            <span className="ds-head-note">Updates as you plan</span>
          </div>
          <div className="ds-tiles pl-tiles">
            <div className="ds-tile">
              <span className="ds-label">Vs no moves</span>
              <span className="ds-tile-value bc-accent">
                <AnimatedNumber value={totalScore - baselineScore} format={(value) => `${formatGain(value)} xP`} />
              </span>
              <span className="ds-tile-note">Against keeping your squad</span>
            </div>
            <div className="ds-tile">
              <span className="ds-label">Transfers</span>
              <span className="ds-tile-value">{moves.length}</span>
              <span className="ds-tile-note">Planned over {weeks.length} gameweeks</span>
            </div>
            <div className="ds-tile">
              <span className="ds-label">Points hit</span>
              <span className={totalHits === 0 ? "ds-tile-value" : "ds-tile-value bc-warn"}>{totalHits === 0 ? "0" : `-${totalHits}`}</span>
              <span className="ds-tile-note">4 for each extra transfer</span>
            </div>
          </div>
        </section>
      </div>

      {/* A failed save, or drafts kept only in this browser, is said here rather than lost quietly. */}
      {(drafts.error || drafts.store.where === "browser") && (
        <p className={drafts.error ? "bc-warn small planner-save-note" : "muted small planner-save-note"} role={drafts.error ? "alert" : undefined}>
          {drafts.error ?? drafts.store.reason ?? "Your plan is saved in this browser only."}
        </p>
      )}

      {/* Your own changes were made on a plan that has since changed: offer the new one, never replace yours silently. */}
      {planChangedSince(currentDraft, snapshot) && (
        <section className="card planner-plan-changed">
          <div className="card-head">
            <h2>The 5-week plan changed since you made these changes</h2>
            <button type="button" className="btn primary" onClick={loadPlan}>Load the new plan</button>
          </div>
          <p className="muted" style={{ margin: 0 }}>The pitch shows your own version. Loading the new plan replaces your moves, chips, captains and lineups.</p>
        </section>
      )}

      {/* Pitch and five-week plan on the left, the week's check and squad
          sheet on the right. The left column sets the row's height; the
          squad sheet fills the right column to match and scrolls inside. */}
      <div className="row planner-row">
        {/* Hidden on phones, where the "Pick who to sell" list replaces the pitch. */}
        <div className="col-wide planner-pitch-col" style={{ flex: "1.25 1 660px" }}>
          <div className="planner-pitch-bar">
            <SegmentedControl
              label="What a click on the pitch does"
              layoutGroup="planner-pitch-mode"
              options={[{ value: "transfers", label: "Transfers" }, { value: "lineup", label: "Lineup" }]}
              value={pitchMode}
              onChange={(mode) => {
                setPitchMode(mode);
                setLineupPick(null);
                setLineupMessage(null);
              }}
            />
            <button type="button" className="btn" onClick={openBrowse}>Browse players</button>
          </div>
          <BroadcastPitch
            title={`GW${selectedWeek} SQUAD`}
            hint={pitchMode === "transfers" ? "Click a player to replace him" : "Click two players to swap them"}
            starters={weekPlan.starters}
            bench={weekPlan.bench}
            captain={weekPlan.captain}
            viceCaptain={weekPlan.viceCaptain}
            players={players}
            week={selectedWeek}
            selectedId={pitchMode === "transfers" ? swapOutId : lineupPick}
            incomingIds={incomingIds}
            captainMultiplier={weekPlan.chip === "3xc" ? 3 : 2}
            noteFor={(id) => pitchNote(snapshot, id, selectedWeek, weekPlan.captain)}
            onPlayerClick={pitchMode === "transfers" ? pickPlayerToReplace : pickForLineup}
          />
          {/* The five-week plan sits under the pitch at its own height; the squad sheet beside them takes up the rest. */}
          {snapshot.solverPlan && (
            <SolverPlanCard
              plan={snapshot.solverPlan}
              snapshot={snapshot}
              onApply={loadPlan}
            />
          )}

        </div>

        <div className="col-narrow" style={{ flex: "1 1 460px" }}>
          <section className="card planner-check">
            <div className="card-head">
              <h2>GW{selectedWeek} check</h2>
            </div>
            <div className="summary-grid">
              <div>
                <span className="muted">Bank after</span>
                <b>
                  {/* Prices are whole tenths, so round the in-between values before formatting. */}
                  <AnimatedNumber value={weekPlan.bankAfter} format={(value) => formatPrice(Math.round(value))} />
                </b>
              </div>
              <div>
                <span className="muted">Free transfers used</span>
                <b className="num">
                  {/* "∞" when transfers are unlimited, as in a team's first week. */}
                  {weekPlan.freeTransfersBefore === null
                    ? `${weekPlan.transfersMade} / ∞`
                    : `${Math.min(weekPlan.transfersMade, weekPlan.freeTransfersBefore)} / ${weekPlan.freeTransfersBefore}`}
                </b>
              </div>
              <div>
                <span className="muted">Points hit</span>
                <b className="num">{weekPlan.hitPoints}</b>
              </div>
            </div>
            <div className="planner-captain">
              <span className="muted">Captain</span>
              <b>{players[weekPlan.captain].name}</b>
              <span className="muted">{weekPlan.captainChosen ? "your pick" : "highest xP"}</span>
              {captains[selectedWeek] !== undefined && (
                <button type="button" className="btn" onClick={() => setCaptains({ ...captains, [selectedWeek]: undefined })}>
                  Use highest xP
                </button>
              )}
            </div>
            {weekPlan.captainNotStarting && (
              <span className="chip warn planner-captain-note">
                {players[captains[selectedWeek]!].name} isn&apos;t in this week&apos;s best eleven
              </span>
            )}
            <ChipPicker
              options={plannerChipsFor(snapshot, selectedWeek, freeHitSquads)}
              chips={chips}
              week={selectedWeek}
              onChange={chooseChips}
            />
            {weekPlan.chip === "wildcard" && weekMoves.length === 0 && (
              <span className="chip warn">Wildcard: transfers are free this week. Click a player to replace him.</span>
            )}
            {selectedWeek === weeks[0] && snapshot.squadSource === "fpl" && weekPlan.problems.length === 0 && (
              <ApplyToFpl
                plan={{
                  gameweek: selectedWeek,
                  moves: weekPlan.freeHitSquad
                    ? freeHitMoves(weekPlan.squad, weekPlan.freeHitSquad, players)
                    : weekMoves.map((move) => ({ outId: move.outId, inId: move.inId })),
                  starters: weekPlan.starters,
                  bench: weekPlan.bench,
                  captain: weekPlan.captain,
                  viceCaptain: weekPlan.viceCaptain,
                  chip: weekPlan.chip,
                }}
              />
            )}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {weekPlan.problems.length === 0 ? (
                <span className="chip good">Budget and club limits OK</span>
              ) : (
                weekPlan.problems.map((problem) => (
                  <span key={problem} className="chip bad">
                    {problem}
                  </span>
                ))
              )}
            </div>
          </section>
          <MakeOrRollCard suggestion={matchingSuggestion(snapshot.suggestions, weekMoves, selectedWeek === weeks[0])} weeks={weeks} />
          {/* Lineup mode on a Mac: the editor sits beside the pitch. */}
          {pitchMode === "lineup" && (
            <LineupEditor
              weekPlan={weekPlan}
              players={players}
              picked={lineupPick}
              message={lineupMessage}
              showList={false}
              className="lineup-editor-pitch desktop-only"
              onPick={pickForLineup}
              onArmband={giveArmband}
              onReset={resetLineup}
            />
          )}
          {/* Last in the column, so it stretches down to the end of the pitch column and scrolls inside. */}
          <WeekMovesCard
            week={selectedWeek}
            windowLength={weeks.length}
            playingSquad={weekPlan.freeHitSquad ?? weekPlan.squad}
            moves={weekPlan.freeHitSquad ? freeHitMoves(weekPlan.squad, weekPlan.freeHitSquad, players) : weekMoves}
            players={players}
            chipLabel={weekPlan.chip ? PLANNER_CHIP_LABELS[weekPlan.chip] : null}
            readOnly={weekPlan.freeHitSquad !== null}
            isComingWeek={selectedWeek === weeks[0]}
            markedOuts={markedOuts}
            selectedId={swapOutId}
            onRemove={(row) => {
              const move = weekMoves.find((planned) => planned.outId === row.outId && planned.inId === row.inId);
              if (move) removeMove(move);
            }}
            onReplace={pickPlayerToReplace}
          />
          {/* Phones only: the pitch is hidden there, so this jumps to the sell list. */}
          <button type="button" className="btn phone-only planner-add-another" onClick={() => scrollIntoViewOnPhone(sellListRef.current)}>
            Add another transfer
          </button>
        </div>

      </div>

      {drawerView && (
        <PlayersDrawer
          view={drawerView}
          minimized={drawerMinimized}
          players={players}
          squad={weekPlan.squad}
          bank={bankBeforeWeek}
          week={selectedWeek}
          windowLength={weeks.length}
          onAdd={addMove}
          onBringIn={pickPlayerToBringIn}
          onBack={() => setBringInId(null)}
          onMinimize={setDrawerMinimized}
          onClose={closeDrawer}
        />
      )}
      <SellList
        ref={sellListRef}
        squad={weekPlan.squad}
        players={players}
        captain={weekPlan.captain}
        sellingIds={weekMoves.map((move) => move.outId)}
        selectedId={swapOutId}
        onSell={pickPlayerToReplace}
        onBrowse={openBrowse}
      />
      {/* Phones: always here, listing all 15 (the pitch is hidden there). */}
      <LineupEditor
        weekPlan={weekPlan}
        players={players}
        picked={lineupPick}
        message={lineupMessage}
        showList={pitchMode === "transfers"}
        className="phone-only"
        onPick={pickForLineup}
        onArmband={giveArmband}
        onReset={resetLineup}
      />
    </>
  );
}

// The lineup on show for a week (yours or the model's), in the shape the editing rules take.
function lineupOf(weekPlan: WeekPlan): LineupChoice {
  return { starters: weekPlan.starters, bench: weekPlan.bench, captain: weekPlan.captain, viceCaptain: weekPlan.viceCaptain };
}

// The sync's single-move suggestion that matches this week's plan, if any.
// Only those carry a value for rolling the transfer, so the card below
// can only judge a move the sync also looked at, and only in the first week.
function matchingSuggestion(suggestions: Suggestion[], weekMoves: PlannedMove[], isFirstWeek: boolean): Suggestion | null {
  if (!isFirstWeek || weekMoves.length !== 1) return null;
  const [move] = weekMoves;
  return suggestions.find((suggestion) => suggestion.out === move.outId && suggestion.in === move.inId) ?? null;
}

// "Make it now or roll?": the move's gain against the value of saving the
// free transfer for next week, using the sync's numbers. Hidden for any
// move the sync didn't suggest, since there's no roll value for it.
function MakeOrRollCard({ suggestion, weeks }: { suggestion: Suggestion | null; weeks: number[] }) {
  if (!suggestion) return null;
  const worthIt = suggestion.advice === "make";
  return (
    <section className="card" aria-label="Make it now or roll">
      <div className="card-head">
        <h2>Make it now or roll?</h2>
      </div>
      <ul className="list">
        <li>
          <span className="grow">This transfer, GW{weeks[0]} to GW{weeks[weeks.length - 1]}</span>
          <b className="gain">{formatGain(suggestion.gain)} xP</b>
        </li>
        {suggestion.hit_cost > 0 && (
          <li>
            <span className="grow">Points hit</span>
            <b className="bc-warn">-{suggestion.hit_cost}</b>
          </li>
        )}
        <li>
          <span className="grow">Value of rolling it</span>
          <b>{formatGain(suggestion.roll_value)} xP</b>
        </li>
      </ul>
      <p style={{ margin: 0 }}>
        <b className={worthIt ? "bc-accent" : "bc-warn"}>{worthIt ? "Make it:" : "Roll it:"}</b>{" "}
        {worthIt
          ? `worth ${formatXp(suggestion.net_gain)} xP more than rolling.`
          : `rolling is worth ${formatXp(-suggestion.net_gain)} xP more.`}
      </p>
    </section>
  );
}

interface ChipPickerProps {
  options: PlannerChip[];
  chips: PlannedChips;
  week: number;
  onChange: (next: PlannedChips) => void;
}

// Pick a chip for the selected week. Choosing one moves it off any other week, since each chip plays once.
function ChipPicker({ options, chips, week, onChange }: ChipPickerProps) {
  if (options.length === 0) return null;
  function choose(value: string) {
    const next: PlannedChips = {};
    for (const [otherWeek, chip] of Object.entries(chips)) {
      if (Number(otherWeek) !== week && chip !== value) next[Number(otherWeek)] = chip;
    }
    if (value) next[week] = value as PlannerChip;
    onChange(next);
  }
  return (
    <label className="chip-picker">
      <span className="muted">Chip this week</span>
      <select className="bc-select" value={chips[week] ?? ""} onChange={(event) => choose(event.target.value)}>
        <option value="">None</option>
        {options.map((chip) => <option key={chip} value={chip}>{PLANNER_CHIP_LABELS[chip]}</option>)}
      </select>
    </label>
  );
}

// A short summary of the five-week plan, with a link to the full explanation.
// Big decisions (a Wildcard, a Free Hit, a hit) are explained on /plan, not here.
function SolverPlanCard({ plan, snapshot, onApply }: { plan: SolverPlan; snapshot: Snapshot; onApply: () => void }) {
  const { players } = snapshot;
  return (
    <section className="card solver-card">
      <div className="card-head">
        <h2>Your {plan.weeks.length}-week plan</h2>
        <span className="muted">{formatGain(plan.gain - plan.normalTransfers.gain)} xP better than normal transfers alone</span>
      </div>
      <ol className="solver-weeks">
        {plan.weeks.map((week) => (
          <li key={week.gameweek} className="solver-week">
            <span className="solver-gw">GW{week.gameweek}</span>
            <span className="solver-moves">
              {week.chip && <span className="bc-set-tag solver-chip">{PLANNER_CHIP_LABELS[week.chip]}</span>}
              {week.chip === "freehit"
                ? "One-week squad"
                : week.moves.length === 0
                  ? <span className="muted">Roll the transfer</span>
                  : week.moves.length > 2
                    ? `${week.moves.length} transfers`
                    : week.moves.map((move) => `${players[String(move.out)].name} → ${players[String(move.in)].name}`).join(", ")}
            </span>
            <span className="solver-meta muted">
              {week.hits > 0 ? <b className="bc-warn">-{week.hits * 4}</b> : `C ${players[String(week.captain)]?.name ?? ""}`}
            </span>
          </li>
        ))}
      </ol>
      <a href="/plan" className="btn">See the full plan and why</a>
      <div className="solver-actions">
        <button type="button" className="btn primary" onClick={onApply}>Load into planner</button>
        <span className="muted">
          Replaces everything you&apos;ve planned so far.
          {!plan.finishedSearch && " The solver hit its time limit, so a slightly better plan may exist."}
        </span>
      </div>
    </section>
  );
}

