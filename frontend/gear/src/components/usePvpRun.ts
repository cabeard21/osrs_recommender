import { useEffect, useRef, useState } from "react";
import type { GearContext, OptimizationProgress } from "../api/contracts";
import { createProgressId, pollOptimizationProgress } from "../api/progress";
import { contextIdentity } from "../state/scenario";
import type { Target } from "./PvpFields";
import type { Draft } from "./PvpGoals";
import type { PvpResult } from "./PvpResults";

export interface Catalog {
  names: Record<number, string>;
  presets: Target[];
  model_version: string;
}
type AcceptedRun = {
  generation: number;
  draft: Draft;
  result: PvpResult;
  snapshot: string;
  contextKey: string;
};

type Issue = { path?: string; field?: string; message: string };
export class PvpError extends Error {
  fields: Record<string, string>;
  constructor(message: string, issues: Issue[] = []) {
    super(message);
    this.fields = Object.fromEntries(
      issues.map((i) => [i.path ?? i.field ?? "", i.message]),
    );
  }
}

async function request<T>(
  signal: AbortSignal,
  body?: object,
  progress?: string | null,
): Promise<T> {
  const response = await fetch("/ui-api/gear/pvp", {
    signal,
    cache: "no-store",
    credentials: "same-origin",
    ...(body && {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(progress ? { "X-Pvp-Progress": progress } : {}),
      },
      body: JSON.stringify(body),
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = data?.error ?? data?.detail ?? data;
    const fields = Array.isArray(error?.fields) ? error.fields : undefined;
    throw new PvpError(
      error?.message ??
        (typeof error === "string" ? error : "PvP request failed"),
      fields,
    );
  }
  return data;
}

export function usePvpCatalog() {
  const [catalog, setCatalog] = useState<Catalog>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    request<Catalog>(controller.signal)
      .then((c) => {
        if (!controller.signal.aborted) setCatalog(c);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [attempt]);
  return { catalog, error, retry: () => retry((n) => n + 1) };
}

export function usePvpRun(context: GearContext) {
  const [accepted, setAccepted] = useState<AcceptedRun>();
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<OptimizationProgress>();
  const [notice, setNotice] = useState("");
  const current = useRef<AbortController | null>(null);
  const contextKey = contextIdentity(context);
  const snapshot = context.snapshotId;
  useEffect(() => {
    if (current.current) {
      current.current = null;
      setPending(false);
      setNotice(
        "Account data changed during the search. Review your settings and rerun.",
      );
    }
    return () => current.current?.abort();
  }, [snapshot]);

  function cancel() {
    current.current?.abort();
    current.current = null;
    setPending(false);
    setNotice("Optimization cancelled.");
  }

  async function run(draft: Draft) {
    if (!snapshot || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setPending(true);
    setProgress(undefined);
    setNotice("");
    const id = createProgressId();
    const stop = id
      ? pollOptimizationProgress(
          "/ui-api/gear",
          id,
          controller.signal,
          fetch,
          setProgress,
        )
      : undefined;
    try {
      const result = await request<PvpResult>(
        controller.signal,
        { ...draft, expected_snapshot_id: snapshot },
        id,
      );
      if (!controller.signal.aborted)
        setAccepted((previous) => ({
          generation: (previous?.generation ?? 0) + 1,
          draft,
          result,
          snapshot,
          contextKey,
        }));
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      stop?.();
      if (current.current === controller) {
        current.current = null;
        setPending(false);
      }
    }
  }
  return {
    accepted,
    pending,
    progress,
    run,
    cancel,
    notice,
    clearNotice: () => setNotice(""),
    contextStale: !!accepted && accepted.contextKey !== contextKey,
    newerSnapshot: !!accepted && accepted.snapshot !== snapshot,
  };
}
