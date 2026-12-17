import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import type { GearContext } from "../api/contracts";
import { useGear } from "../state/GearProvider";
import { RunBar } from "./RunBar";
import { RunStatus } from "./RunStatus";
import { LiveAccountContext } from "./LiveAccountContext";
import { ResultFreshness } from "./ResultFreshness";
import { EQUIPMENT_ACCESS_LABELS } from "./resultFormat";
import { Names } from "./PvpFields";
import { initialDraft, type Draft } from "./PvpGoals";
import { PvpSetup, validatePvp } from "./PvpSetup";
import { PvpResults } from "./PvpResults";
import { downloadPvp, loadPvpDraft } from "./pvpStorage";
import { PvpError, usePvpCatalog, usePvpRun, type Catalog } from "./usePvpRun";
import "../styles/pvp.css";

function readback(d: Draft) {
  const opponents = d.targets.filter((t) => t.weight > 0).length;
  const valid = (n: number) =>
    Number.isFinite(n) ? n.toLocaleString("en-US") : "—";
  return [
    Object.keys(d.roles).length + " sets",
    opponents + (opponents === 1 ? " opponent" : " opponents"),
    EQUIPMENT_ACCESS_LABELS[d.mode as keyof typeof EQUIPMENT_ACCESS_LABELS],
    valid(d.budget_gp) + " GP",
    d.optimization_mode === "fast" ? "Fast" : "Thorough",
    valid(d.max_swaps) +
      (d.max_swaps === 1 ? " action" : " actions") +
      " each way",
    valid(d.reserved_supply_slots) + " reserved slots",
  ].join(" · ");
}

function reveal(element: HTMLElement | null) {
  element?.focus({ preventScroll: true });
  element?.scrollIntoView?.({ block: "start" });
}

function focusError(root: HTMLElement | null, alert: HTMLElement | null) {
  const input = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
  for (
    let parent = input?.closest("details");
    parent;
    parent = parent.parentElement?.closest("details")
  ) {
    parent.open = true;
  }
  reveal(input ?? alert);
}

export function PvpWorkspace({ active = true }: { active?: boolean }) {
  const { state, contextError, loadContext } = useGear();
  const { catalog, error, retry } = usePvpCatalog();
  const context = state.context;
  return (
    <>
      {contextError && (
        <div className="notice error" role="alert">
          {contextError}{" "}
          <button type="button" onClick={() => void loadContext()}>
            Retry account
          </button>
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}{" "}
          <button type="button" onClick={retry}>
            Retry presets
          </button>
        </div>
      )}
      {context && catalog ? (
        <PlayerWorkspace
          key={context.playerId}
          context={context}
          catalog={catalog}
          active={active}
        />
      ) : (
        !error &&
        !contextError && (
          <p role="status">Loading account and opponent presets…</p>
        )
      )}
    </>
  );
}

function PlayerWorkspace({
  context,
  catalog,
  active,
}: {
  context: GearContext;
  catalog: Catalog;
  active: boolean;
}) {
  const defaults = () =>
    initialDraft(catalog.presets, context.live?.account?.skills.magic?.level);
  const [draft, edit] = useState<Draft>(defaults);
  const [revision, resetFields] = useState(0);
  const [status, message] = useState("");
  const [failure, setFailure] = useState<PvpError>();
  const [checked, check] = useState(false);
  const {
    accepted,
    pending,
    progress,
    run,
    cancel,
    notice,
    clearNotice,
    contextStale,
    newerSnapshot,
  } = usePvpRun(context);
  const playerId = context.live
    ? context.live.account?.player_id
    : context.playerId;
  const storageKey = playerId == null ? null : "gear.pvp.v1." + playerId;
  const configuration = useRef<HTMLElement>(null);
  const output = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const previous = useRef(accepted);
  const changed =
    !!accepted && JSON.stringify(accepted.draft) !== JSON.stringify(draft);
  const outdated = changed || contextStale;
  const localErrors = checked ? validatePvp(draft, context) : {};
  const errors = { ...localErrors, ...failure?.fields };

  useEffect(() => {
    const completed = accepted && accepted !== previous.current;
    previous.current = accepted;
    if (completed && active) reveal(output.current);
  }, [accepted, active]);

  useEffect(() => {
    if (active && failure && !pending)
      focusError(configuration.current, alert.current);
  }, [failure, pending, active]);

  function update(patch: Partial<Draft>) {
    edit({ ...draft, ...patch });
    message("");
    clearNotice();
    setFailure(undefined);
  }
  function replace(d: Draft) {
    update(d);
    check(false);
    resetFields((n) => n + 1);
  }
  function valid() {
    const issues = validatePvp(draft, context);
    check(true);
    if (!Object.keys(issues).length) return true;
    setFailure(new PvpError("Review the highlighted settings."));
    return false;
  }
  function save(load: boolean) {
    if (!storageKey) return;
    try {
      if (load) replace(loadPvpDraft(storageKey));
      else {
        if (!valid()) return;
        localStorage.setItem(storageKey, JSON.stringify(draft));
      }
      setFailure(undefined);
      message(load ? "Loaded saved setup" : "Setup saved locally");
    } catch (error) {
      message("");
      setFailure(new PvpError((error as Error).message));
    }
  }
  async function optimize() {
    if (!active || pending || !context.snapshotId || !valid()) return;
    message("");
    setFailure(undefined);
    try {
      await run(draft);
    } catch (error) {
      setFailure(
        error instanceof PvpError
          ? error
          : new PvpError((error as Error).message),
      );
    }
  }
  const actions = (
    <>
      {accepted && (
        <>
          <button
            type="button"
            className="stacked-only"
            onClick={() => reveal(configuration.current)}
          >
            Edit settings
          </button>
          <button type="button" onClick={() => reveal(output.current)}>
            View results
          </button>
        </>
      )}
      {changed && accepted && !pending && (
        <button type="button" onClick={() => replace(accepted.draft)}>
          Restore run settings
        </button>
      )}
      {pending ? (
        <button type="button" onClick={cancel}>
          Cancel optimization
        </button>
      ) : (
        <button
          type="submit"
          form="pvp-editor"
          className={outdated || !accepted ? "primary" : undefined}
          disabled={!context.snapshotId}
        >
          {accepted ? "Reoptimize" : "Run optimization"}
        </button>
      )}
    </>
  );

  return (
    <Names.Provider value={catalog.names}>
      <form
        hidden
        id="pvp-handoff"
        onSubmit={(event) => {
          event.preventDefault();
          if (active) downloadPvp(draft, catalog.model_version, accepted);
        }}
      />
      <RunBar active={active} actions={actions}>
        <h1>PvP Tribrid</h1>
        {pending ? (
          <RunStatus message="Searching tribrid setups…" progress={progress} />
        ) : (
          <p className="run-readback">{readback(draft)}</p>
        )}
        {changed && (
          <span className="badge">Settings changed since this result</span>
        )}
      </RunBar>
      <LiveAccountContext />
      {(status || notice) && (
        <p className="notice" role="status">
          {status || notice}
        </p>
      )}
      {failure && (
        <div role="alert" ref={alert} tabIndex={-1} className="notice error">
          {failure.message}
          {Object.entries(failure.fields).map(([path, error]) => (
            <p key={path}>{error}</p>
          ))}
        </div>
      )}
      <div
        className={
          "workspace multi-workspace pvp-workspace" +
          (accepted ? " has-result" : "")
        }
      >
        <form
          id="pvp-editor"
          className="config-lock pvp-editor"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void optimize();
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              event.target instanceof HTMLInputElement &&
              !event.target.hasAttribute("data-run-on-enter")
            )
              event.preventDefault();
          }}
        >
          <fieldset className="config-lock" disabled={pending}>
            <section
              className="panel configuration"
              ref={configuration}
              tabIndex={-1}
              aria-labelledby="pvp-parameters"
            >
              <div className="setup-heading">
                <h2 id="pvp-parameters" className="eyebrow">
                  <SlidersHorizontal size={17} /> Optimization parameters
                </h2>
                <details className="saved-setups">
                  <summary>Saved setups</summary>
                  <p>
                    One PvP setup per account in this browser. Saving replaces
                    the previous setup.
                  </p>
                  <div className="button-row">
                    <button
                      type="button"
                      disabled={!storageKey}
                      onClick={() => save(false)}
                    >
                      Save PvP setup
                    </button>
                    <button
                      type="button"
                      disabled={!storageKey}
                      onClick={() => save(true)}
                    >
                      Load PvP setup
                    </button>
                    <button type="button" onClick={() => replace(defaults())}>
                      Reset
                    </button>
                  </div>
                </details>
              </div>
              <PvpSetup
                key={revision}
                draft={draft}
                update={update}
                presets={catalog.presets}
                errors={errors}
              />
            </section>
          </fieldset>
        </form>
        {accepted && (
          <div className="result-column" tabIndex={-1} ref={output}>
            <ResultFreshness
              outdated={outdated}
              draftChanged={changed}
              newerSnapshot={newerSnapshot}
              contextStale={contextStale}
            />
            {accepted.draft.mode === "future" && (
              <p className="notice">
                Hypothetical access · this result uses the submitted
                assumptions.
              </p>
            )}
            <PvpResults
              key={accepted.generation}
              result={accepted.result}
              names={accepted.result.names ?? catalog.names}
            />
          </div>
        )}
      </div>
    </Names.Provider>
  );
}
