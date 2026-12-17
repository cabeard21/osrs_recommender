import { PvpWorkspace } from "./components/PvpWorkspace";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  Box,
  Download,
  History,
  LayoutDashboard,
  Settings,
  SlidersHorizontal,
  Swords,
} from "lucide-react";
import { useGear } from "./state/GearProvider";
import { describeDraftChanges } from "./state/draftChanges";
import { ConfigurationPanel } from "./components/ConfigurationPanel";
import { RunReadback } from "./components/RunReadback";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ResultWorkspace } from "./components/ResultWorkspace";
import { ItemInspector } from "./components/ItemInspector";
import { Dialog } from "./components/Dialog";
import { Timestamp } from "./components/Timestamp";
import { RunStatus } from "./components/RunStatus";
import { RunBar } from "./components/RunBar";
import { LiveAccountContext } from "./components/LiveAccountContext";
import type { FixtureFailure } from "./api/contracts";
import { optimizationRequest } from "./api/optimizationRequest";
import "./styles/gear-header.css";

const STACKED_LAYOUT_QUERY = "(max-width: 900px)";

function focusFirstInvalidField(workspace: HTMLElement | null) {
  const field = workspace?.querySelector<HTMLElement>(
    '.configuration [aria-invalid="true"]',
  );
  if (!field) return false;
  for (
    let section = field.closest("details");
    section;
    section = section.parentElement?.closest("details") ?? null
  )
    section.open = true;
  field.focus();
  return true;
}

export default function App() {
  const {
    state,
    liveMode,
    current,
    progress,
    itemById,
    dispatch,
    edit,
    run,
    cancel,
    contextError,
    loadContext,
    failure,
    setFailure,
    equipmentStatus,
    changeEquipmentStatus,
  } = useGear();
  const [pvp, setPvp] = useState(liveMode && location.hash === "#pvp");
  useEffect(() => {
    const change = () => setPvp(liveMode && location.hash === "#pvp");
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, [liveMode]);
  const [visited, setVisited] = useState(pvp);
  useEffect(() => {
    if (pvp) setVisited(true);
  }, [pvp]);
  const [menu, setMenu] = useState(false);
  const regularWorkspace = useRef<HTMLElement>(null);
  const validationRef = useRef<HTMLParagraphElement>(null);
  const [runAttempt, setRunAttempt] = useState(0);
  useEffect(() => {
    if (
      !pvp &&
      current.error &&
      current.errorIsValidation &&
      !focusFirstInvalidField(regularWorkspace.current)
    )
      validationRef.current?.focus();
  }, [pvp, current.error, current.errorIsValidation, runAttempt]);
  // Selecting a tradeoff updates parsed solutions within the same live run.
  const resultIdentity = current.result?.live ?? current.result;
  const lastResult = useRef({ mode: state.mode, result: resultIdentity });
  useEffect(() => {
    const previous = lastResult.current;
    lastResult.current = { mode: state.mode, result: resultIdentity };
    if (
      pvp ||
      previous.mode !== state.mode ||
      !resultIdentity ||
      previous.result === resultIdentity ||
      !window.matchMedia(STACKED_LAYOUT_QUERY).matches
    )
      return;
    regularWorkspace.current
      ?.querySelector(".result-column")
      ?.scrollIntoView?.();
  }, [pvp, state.mode, resultIdentity]);
  const solution = current.result?.solutions.find(
    (s) => s.id === current.solutionId,
  );
  const navigate = (mode: "single" | "multi") => {
    setPvp(false);
    location.hash = mode;
    dispatch({ type: "navigate", mode });
  };
  const handleRun = () => {
    setRunAttempt((previous) => previous + 1);
    void run();
  };
  const runOnEnter = (event: KeyboardEvent<HTMLFieldSetElement>) => {
    const field = event.target;
    if (
      event.key !== "Enter" ||
      event.nativeEvent.isComposing ||
      !(field instanceof HTMLInputElement) ||
      !field.matches("[data-run-on-enter]")
    )
      return;
    event.preventDefault();
    handleRun();
  };
  const scrollToSection = (selector: string) =>
    regularWorkspace.current?.querySelector(selector)?.scrollIntoView?.();
  const nav = (
    <>
      <div className="brand">
        <Box className="gold" />
        <div>
          <strong>RUNIC LEDGER</strong>
          <small className="gold">GEAR</small>
        </div>
      </div>
      <span className="eyebrow nav-label">Operations</span>
      <nav aria-label="Workspace navigation">
        <a href="/">
          <LayoutDashboard size={18} />
          Dashboard
        </a>
        <a href="/gear" aria-current="page">
          <Swords size={18} />
          Gear optimizer
        </a>
        <a href="/gear-legacy">
          <History size={18} />
          Legacy gear view
        </a>
        <a
          href={`/gear?view=tradeoff-lab${state.mode === "multi" ? "#multi" : ""}`}
        >
          <SlidersHorizontal size={18} />
          Explore example
        </a>
      </nav>
      <div className="sidebar-footer">
        <a href="/settings">
          <Settings size={18} />
          Settings
        </a>
        {!liveMode && <div className="badge">Fixture mode · offline data</div>}
      </div>
    </>
  );
  const outdatedChanges =
    current.draftChanged && current.result
      ? describeDraftChanges(current.draft, current.result.scenario.request)
      : [];
  const isRunEmphasized =
    !current.result || current.outdated || current.pending;
  const hypothetical =
    current.draft.mode === "future" ||
    current.draft.assumptions.attack ||
    current.draft.assumptions.quest ||
    current.draft.assumptions.acquired ||
    current.draft.assumptions.skillLevels ||
    current.draft.assumptions.completedQuests;
  const downloadHandoff = () => {
    const { attempt, submitted } = current;
    const handoffText = JSON.stringify(
      {
        source: liveMode
          ? "Live Gear optimizer"
          : "DETERMINISTIC FIXTURE — NOT ACCOUNT DATA",
        submitted,
        attempt:
          attempt && submitted
            ? {
                ...attempt,
                request: optimizationRequest(submitted),
                elapsed_seconds: Math.max(
                  0,
                  ((attempt.finishedAt
                    ? Date.parse(attempt.finishedAt)
                    : Date.now()) -
                    Date.parse(attempt.startedAt)) /
                    1000,
                ),
              }
            : null,
        draft: current.draft,
        result: current.result,
        trial: current.trial,
      },
      null,
      2,
    );
    const file = new Blob([handoffText], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = "gear-chatgpt-handoff.json";
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  };
  const pendingMessage = liveMode
    ? current.draft.optimizationMode === "thorough"
      ? "Searching supported configurations and additional complete combinations… Thorough can take substantially longer. Settings are locked until it finishes or you cancel."
      : "Searching supported configurations…"
    : "Running deterministic fixture…";
  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          const workspace = document.getElementById("main");
          workspace?.focus({ preventScroll: true });
          workspace?.scrollIntoView?.();
        }}
      >
        Skip to workspace
      </a>
      <aside className="sidebar" aria-label="Application navigation">
        {nav}
      </aside>
      {menu && (
        <Dialog title="Navigation" onClose={() => setMenu(false)}>
          {nav}
        </Dialog>
      )}
      <div className="main-shell">
        <header className={liveMode ? "header header-live" : "header"}>
          <button
            className="mobile-menu"
            onClick={() => setMenu(true)}
            aria-label="Open navigation"
          >
            ☰
          </button>
          <div className="header-modes">
            <button
              aria-pressed={!pvp && state.mode === "single"}
              onClick={() => navigate("single")}
            >
              Single-style
            </button>
            <button
              aria-pressed={!pvp && state.mode === "multi"}
              onClick={() => navigate("multi")}
            >
              Multi-style
            </button>
            {liveMode && (
              <button
                aria-pressed={pvp}
                onClick={() => {
                  location.hash = "pvp";
                  setPvp(true);
                }}
              >
                PvP Tribrid
              </button>
            )}
          </div>
          <span className={liveMode ? "account account-live" : "account"}>
            <strong>
              {state.context?.displayName ??
                (liveMode
                  ? contextError
                    ? "Account unavailable"
                    : "Loading account…"
                  : "Loading demo…")}
            </strong>
            {!liveMode && <small>Account fixture</small>}
          </span>
          <button
            className="header-handoff"
            type={pvp ? "submit" : "button"}
            form={pvp ? "pvp-handoff" : undefined}
            onClick={pvp ? undefined : downloadHandoff}
            aria-label="Download ChatGPT handoff"
            title="Download ChatGPT handoff"
          >
            <Download size={18} aria-hidden="true" />
            <span>Download ChatGPT handoff</span>
          </button>
        </header>
        {(pvp || visited) && (
          <main hidden={!pvp} id={pvp ? "main" : undefined} tabIndex={-1}>
            <ErrorBoundary>
              <PvpWorkspace active={pvp} />
            </ErrorBoundary>
          </main>
        )}
        <main
          ref={regularWorkspace}
          hidden={pvp}
          id={pvp ? undefined : "main"}
          tabIndex={-1}
        >
          {!liveMode && (
            <div className="demo-banner">
              DEMO DATA · Deterministic fixtures only. No live account data,
              optimizer output, or account changes.{" "}
              <a href="?mode=live">Open live account</a>
            </div>
          )}
          {hypothetical && (
            <div role="status" className="notice">
              Hypothetical draft · explicit assumptions apply only to this
              scenario.
            </div>
          )}
          <RunBar
            active={!pvp}
            actions={
              <>
                {current.result && (
                  <>
                    <button
                      className="stacked-only"
                      onClick={() => scrollToSection(".configuration")}
                    >
                      Edit settings
                    </button>
                    <button onClick={() => scrollToSection(".result-column")}>
                      View results
                    </button>
                  </>
                )}
                {current.draftChanged &&
                  current.acceptedDraft &&
                  !current.pending && (
                    <button onClick={() => edit(current.acceptedDraft!)}>
                      Restore run settings
                    </button>
                  )}
                <button
                  className={isRunEmphasized ? "primary" : undefined}
                  disabled={!state.context?.snapshotId || current.pending}
                  onClick={handleRun}
                >
                  {liveMode
                    ? current.pending
                      ? "Optimizing…"
                      : current.result
                        ? "Reoptimize"
                        : "Run optimization"
                    : current.pending
                      ? "Simulating…"
                      : current.result
                        ? "Re-run fixture optimization"
                        : "Run fixture optimization"}
                </button>
                {current.pending && (
                  <button onClick={cancel}>
                    {liveMode ? "Cancel optimization" : "Cancel simulation"}
                  </button>
                )}
              </>
            }
          >
            <h1>
              {state.mode === "single"
                ? "Single-style optimizer"
                : "Multi-style planner"}
            </h1>
            {current.pending && (
              <RunStatus
                key={`${state.mode}:${current.generation}`}
                message={pendingMessage}
                progress={progress}
              />
            )}
            {!current.pending && <RunReadback />}
            {current.draftChanged && !current.pending && (
              <span className="badge">
                Settings changed since this result
                {outdatedChanges.length > 0 &&
                  `: ${outdatedChanges.join(" · ")}`}
              </span>
            )}
            {current.error && current.errorIsValidation && (
              <p
                role="alert"
                className="field-error"
                tabIndex={-1}
                ref={validationRef}
              >
                {current.error}
              </p>
            )}
          </RunBar>
          {contextError && (
            <div className="panel" role="alert">
              {contextError}
              {state.context && <p>Displayed data may be stale.</p>}
              <button onClick={() => void loadContext()}>Retry context</button>
            </div>
          )}
          {!state.context && !contextError && (
            <p role="status">
              {liveMode ? "Loading account data…" : "Loading fixture context…"}
            </p>
          )}
          {liveMode && <LiveAccountContext />}
          {current.runNotice && (
            <div role="status" className="notice">
              {current.runNotice}
            </div>
          )}
          {current.error && !current.errorIsValidation && (
            <div role="alert" className="notice error">
              {current.error}
              <button onClick={() => void run()}>
                {liveMode ? "Retry optimization" : "Retry simulation"}
              </button>
            </div>
          )}
          <div
            className={`workspace ${current.slot ? "inspector-open" : ""} ${state.mode === "multi" ? "multi-workspace" : ""} ${current.result ? "has-result" : ""}`}
          >
            <fieldset
              className="config-lock"
              onKeyDown={runOnEnter}
              disabled={
                current.pending && current.draft.optimizationMode === "thorough"
              }
            >
              <ConfigurationPanel />
            </fieldset>
            <ErrorBoundary>
              <ResultWorkspace />
            </ErrorBoundary>
            <details
              className="analysis-column"
              aria-label="Simulation status and provenance"
            >
              <summary>Search information and provenance</summary>
              <section className="panel">
                <h2>
                  <SlidersHorizontal size={18} /> Optimizer engine
                </h2>
                <div className="raised">
                  <h3 className="blue">
                    {current.pending
                      ? liveMode
                        ? "Optimization in progress"
                        : "Simulation pending"
                      : current.result
                        ? liveMode
                          ? "Result ready"
                          : "Fixture ready"
                        : "Awaiting execution"}
                  </h3>
                  <p>
                    {liveMode
                      ? "Calculates ordinary-attack DPS using your account requirements, exact items, locks, exclusions and purchase budget. The search is bounded, so results are the best configurations found."
                      : "Deterministic UI fixtures demonstrate the workflow. Configuration is recorded, but no search or calculation runs."}
                  </p>
                </div>
                <h3 className="eyebrow">What this does not model</h3>
                <p>
                  {liveMode
                    ? "Ordinary attacks can include selected combat prayers and fresh potion boosts. Scored specials, survivability, encounter completion estimates, and Multi manual trials are outside this model."
                    : "Fixture locks, exclusions, and manual trials demonstrate state changes. Use live account mode for full validation."}
                </p>
                {!liveMode && (
                  <>
                    <label>
                      Demo outcome
                      <select
                        value={failure}
                        onChange={(e) =>
                          setFailure(e.target.value as FixtureFailure)
                        }
                      >
                        <option value="none">Success fixture</option>
                        <option value="busy">Busy fixture</option>
                        <option value="no-solution">No solution fixture</option>
                        <option value="error">Error fixture</option>
                      </select>
                    </label>
                    <label>
                      Demo equipment observations
                      <select
                        value={equipmentStatus}
                        onChange={(e) =>
                          changeEquipmentStatus(
                            e.target.value as typeof equipmentStatus,
                          )
                        }
                      >
                        <option value="observed">Complete fixture scan</option>
                        <option value="partial">Partial fixture scan</option>
                        <option value="unknown">Missing fixture scan</option>
                      </select>
                    </label>
                  </>
                )}
              </section>
              {current.result && (
                <section className="panel">
                  <h2>Result provenance</h2>
                  <p>
                    {liveMode ? "Account" : "Fixture"} snapshot:{" "}
                    {current.result.snapshotId}
                  </p>
                  <p>
                    Evaluated: <Timestamp value={current.result.evaluatedAt} />
                  </p>
                  <p>
                    {current.result.catalogVersion}
                    <br />
                    {current.result.modelVersion}
                    <br />
                    {current.result.priceRevision}
                  </p>
                  {current.result.warnings.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                  {current.result.live?.result.search.candidate_truncation ===
                    true && (
                    <p className="notice">
                      Candidate pruning truncated the search. Global optimality
                      is not established.
                    </p>
                  )}
                  {current.result.live && (
                    <details>
                      <summary>Search diagnostics</summary>
                      <pre className="fact-json">
                        {JSON.stringify(
                          current.result.live.result.search,
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  )}
                  {solution && (
                    <>
                      <h3 className="eyebrow">
                        {liveMode
                          ? "Additional purchase estimate"
                          : "Additional purchase example"}
                      </h3>
                      <strong className="gold numeric">
                        {solution.cost.toLocaleString()} GP
                      </strong>
                      <p>
                        {solution.purchases
                          .map((id) => itemById(id)?.name)
                          .join(", ") ||
                          (liveMode
                            ? "No additional purchases required"
                            : "No additional purchases in this fixture")}
                      </p>
                      <button onClick={downloadHandoff}>
                        Download handoff with purchases
                      </button>
                    </>
                  )}
                </section>
              )}
              <section className="panel">
                <h3 className="eyebrow gold">ChatGPT // MCP handoff</h3>
                <button onClick={downloadHandoff}>Download handoff</button>
              </section>
            </details>
          </div>
          <footer>
            RUNIC LEDGER // GEAR{" "}
            {liveMode ? (
              <a href="?mode=fixture">Open separate fixture demonstration</a>
            ) : (
              <span>
                Fixture observations:{" "}
                {state.context?.observedAt ? (
                  <Timestamp value={state.context.observedAt} />
                ) : (
                  "not loaded"
                )}
              </span>
            )}
          </footer>
        </main>
      </div>
      {!pvp && current.slot && (
        <ErrorBoundary>
          <ItemInspector />
        </ErrorBoundary>
      )}
    </div>
  );
}
