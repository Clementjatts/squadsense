"use client";

// Saved drafts for the Transfer Planner. usePlannerDrafts restores your
// last draft when the Planner opens (or the latest five-week plan, if you
// haven't changed it) and saves it again a second after each change.

import { useEffect, useRef, useState } from "react";
import { CURRENT_DRAFT, isEmptyDraft, loadDrafts, openingDraft, saveDraft, type DraftStore, type PlannerDraft } from "@/lib/drafts";
import type { Snapshot } from "@/lib/types";

const SAVE_DELAY_MS = 1000;

interface DraftsOptions {
  snapshot: Snapshot;
  current: PlannerDraft;
  onRestore: (draft: PlannerDraft) => void; // called once, with your last draft, when the Planner opens
}

export interface PlannerDrafts {
  store: DraftStore; // where the draft is kept, and why when it's only this browser
  error: string | null; // why the last save failed, for the Planner to show
}

export function usePlannerDrafts({ snapshot, current, onRestore }: DraftsOptions): PlannerDrafts {
  const [store, setStore] = useState<DraftStore>({ where: "shared", reason: null });
  const [restored, setRestored] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restoreOnce = useRef(onRestore);
  const hasRestored = useRef(false); // the saved draft goes back in once per visit; a newer snapshot is the Planner's job

  // Load the saved draft once and put it back into the Planner.
  useEffect(() => {
    let cancelled = false;
    loadDrafts().then(({ store: found, drafts }) => {
      if (cancelled) return;
      setStore(found);
      // Your own last draft, or the latest five-week plan when you haven't changed anything.
      const last = drafts.find((saved) => saved.name === CURRENT_DRAFT);
      const draft = openingDraft(last?.draft ?? null, snapshot);
      if (!hasRestored.current && !isEmptyDraft(draft)) restoreOnce.current(draft);
      hasRestored.current = true;
      setRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, [snapshot]);

  // Save the current draft a moment after each change, but only once the
  // saved one has been restored, so an empty Planner never overwrites it.
  const currentKey = JSON.stringify(current);
  useEffect(() => {
    if (!restored) return;
    const timer = setTimeout(() => {
      saveDraft(CURRENT_DRAFT, JSON.parse(currentKey) as PlannerDraft, store)
        .then((used) => {
          setStore(used);
          setError(null);
        })
        .catch((failure: Error) => setError(failure.message));
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [currentKey, restored, store]);

  return { store, error };
}
