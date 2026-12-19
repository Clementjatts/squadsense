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
import { PLANNER_CHIP_LABELS } from "./planner/chipLabels";
import { PlannerTopRow } from "./planner/PlannerTopRow";
import { WeekDecisionsCard } from "./planner/WeekDecisionsCard";
import { formatFreeTransfers, formatGain, formatPrice, formatXp } from "@/lib/format";
import {
  planScore, plannerRequest, setArmband, simulatePlan, swapInLineup,
  type FreeHitSquads, type LineupChoice, type PlannedCaptains, type PlannedChips, type PlannedLineups, type PlannedMove, type PlannerChip, type WeekPlan,
} from "@/lib/planning";
import { pitchNote } from "@/lib/dashboard";
import { freeHitSquadsFrom } from "@/lib/plannedWeek";
import { DRAFT_VERSION, isPlanCopy, newerPlan, planChangedSince, planWildcardMoves, recommendedDraft, type PlannerDraft } from "@/lib/drafts";
import type { Player, SolverPlan, Snapshot, Suggestion } from "@/lib/types";

// The same width the phone CSS uses, so the scrolling below only happens on phones.
const PHONE_QUERY = "(max-width: 560px)";

// Scrolls a card to the top of the screen on phones, where it may be far
// from what was just tapped. On wider screens everything is already in view.
function scrollIntoViewOnPhone(element: HTMLElement | null) {
  if (element && window.matchMedia(PHONE_QUERY).matches) element.scrollIntoView({ behavior: "smooth", block: "start" });
}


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

interface PlannerProps {
  snapshot: Snapshot;
  markedOuts: number[]; // players already marked "Done on FPL" as sold in the coming week (their moves show as made)
  markError: string | null; // why those marks couldn't be read, if they couldn't
  madeLine: string | null; // "Already made on FPL: ..." for the coming week, worked out on the server
}

export function Planner({ snapshot, markedOuts, markError, madeLine }: PlannerProps) {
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
    window.history.replaceState(null, "", "/");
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
  // True once the plan on screen differs from the sync's, so the decisions card says so.
  const yourOwn = Boolean(snapshot.solverPlan) && !isPlanCopy(currentDraft, snapshot);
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
  }

  // Closes the drawer and forgets whoever was picked in it.
  function closeDrawer() {
    setSwapOutId(null);
    setBringInId(null);
    setBringInFromBrowse(false);
    setBrowsing(false);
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
      {/* Top row: the selected week's projection and the five gameweek
          tiles, beside the money and the plan's totals. All update as you plan. */}
      <PlannerTopRow
        snapshot={snapshot}
        plans={plans}
        weekPlan={weekPlan}
        gainOverNoMoves={totalScore - baselineScore}
        onChooseWeek={chooseWeek}
      />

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
            <button type="button" className="btn" data-opens-drawer onClick={openBrowse}>Browse players</button>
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
          <WeekDecisionsCard
            snapshot={snapshot}
            weekPlan={weekPlan}
            weekMoves={weekMoves}
            isComingWeek={selectedWeek === weeks[0]}
            yourOwn={yourOwn}
            markedOuts={markedOuts}
            markError={markError}
            madeLine={madeLine}
            chipOptions={plannerChipsFor(snapshot, selectedWeek, freeHitSquads)}
            chips={chips}
            onChangeChips={chooseChips}
            onUseHighestXp={captains[selectedWeek] !== undefined ? () => setCaptains({ ...captains, [selectedWeek]: undefined }) : null}
            pickedCaptainName={weekPlan.captainNotStarting ? players[captains[selectedWeek]!].name : null}
            footer={
              <>
                {weekPlan.chip === "wildcard" && weekMoves.length === 0 && (
                  <span className="chip warn">Wildcard: transfers are free this week. Click a player to replace him.</span>
                )}
                <div className="pl-checks">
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
              </>
            }
          />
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
          players={players}
          squad={weekPlan.squad}
          bank={bankBeforeWeek}
          week={selectedWeek}
          windowLength={weeks.length}
          onAdd={addMove}
          onBringIn={pickPlayerToBringIn}
          onBack={() => setBringInId(null)}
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
        <button type="button" className="btn primary" onClick={onApply}>Reset to the plan</button>
        <span className="muted">
          Undoes your own changes and puts the plan back.
          {!plan.finishedSearch && " The solver hit its time limit, so a slightly better plan may exist."}
        </span>
      </div>
    </section>
  );
}

