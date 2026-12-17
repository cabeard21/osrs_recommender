import { memo, useMemo, useRef, useState } from "react";
import { Scale, Shield, Users } from "lucide-react";
import type { JointTransitionDTO } from "../api/contracts";
import { PvpEquipment } from "./PvpEquipment";
import { PvpMatchups } from "./PvpMatchups";
import { PvpTradeoffs, PvpWeights } from "./PvpTradeoffs";
import { formatPvpNumber as num } from "./pvpLabels";
import "./PvpResults.css";

export type Metrics = Record<string, number>;
export type Names = Record<number, string>;
interface Matchup {
  name: string;
  weight: number;
  accuracy: number;
  freeze: number;
  damage: number;
  dps: number;
  max_hit: number;
}
interface Loadout {
  equipment: Metrics;
  attack: string;
  stance: string;
  rolls: Metrics;
  energy: number;
  matchups: Matchup[];
}
export interface Point {
  id: string;
  score: number;
  aggregate_score: number;
  objective_values: Metrics;
  loadouts: Record<string, Loadout>;
  ko_curve: number[];
  ko_by_target: number[];
  transitions: JointTransitionDTO[];
  purchase_cost_gp: number;
  maximum_actions: number;
  max_gear_inventory_slots: number;
}
export interface PvpResult {
  frontiers: { limit: number | null; points: Point[] }[];
  references: Metrics;
  warnings: string[];
  diagnostics: unknown;
  names?: Names;
  inventory_form_ids?: Record<number, number>;
  model_version: string;
  fingerprint: string;
  scenario: {
    roles: Record<string, { prayers: string[]; weight: number }>;
    objectives: Metrics;
    ko_hp: number;
    opener: string;
    tank_share: number;
    max_swaps: number;
    reserved_supply_slots: number;
    expected_snapshot_id?: string;
    potions: string[];
    freeze_spell: string;
  };
}

const sumActions = (p: Point) =>
  p.transitions.reduce((a, b) => a + b.action_count, 0);
const activeWeight = (refs: Metrics, w: Metrics) =>
  Object.keys(refs).reduce((s, k) => s + (refs[k] > 0 ? w[k] || 0 : 0), 0);

export function aggregate(values: Metrics, refs: Metrics, weights: Metrics) {
  const total = activeWeight(refs, weights);
  return total
    ? (100 *
        Object.keys(refs).reduce(
          (s, k) =>
            s + (refs[k] > 0 ? (values[k] / refs[k]) * (weights[k] || 0) : 0),
          0,
        )) /
        total
    : 0;
}
function ranked(points: Point[], refs: Metrics, w: Metrics) {
  return points
    .map((p) => ({
      ...p,
      aggregate_score: aggregate(p.objective_values, refs, w),
    }))
    .sort(
      (a, b) =>
        b.aggregate_score - a.aggregate_score ||
        a.maximum_actions - b.maximum_actions ||
        sumActions(a) - sumActions(b) ||
        a.purchase_cost_gp - b.purchase_cost_gp ||
        a.id.localeCompare(b.id),
    );
}

const views = [
  ["Equipment & switches", Shield],
  ["Matchups", Users],
  ["Tradeoffs", Scale],
] as const;
type View = (typeof views)[number][0];

function Verdict({
  point,
  rank,
  count,
  capacity,
  limit,
}: {
  point: Point;
  rank: number;
  count: number;
  capacity: number;
  limit: number | null;
}) {
  const stats = [
    ["Aggregate score", num(point.aggregate_score) + " / 100"],
    ["Regular DPS", num(point.score)],
    ["Purchase cost", num(point.purchase_cost_gp) + " GP"],
    [
      "Max actions each way",
      limit === null
        ? String(point.maximum_actions)
        : point.maximum_actions + " / " + limit,
    ],
    ["Peak gear slots", point.max_gear_inventory_slots + " / " + capacity],
  ];
  return (
    <div aria-live="polite" aria-atomic="true">
      <div className="section-title">
        <h2>
          {rank === 1 ? "Best tribrid setup found" : "Selected tribrid setup"}
        </h2>
        <span className="badge">
          Rank {rank} of {count}
        </span>
      </div>
      <dl className="pvp-verdict">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="numeric">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export const PvpResults = memo(function PvpResults({
  result,
  names,
}: {
  result: PvpResult;
  names: Names;
}) {
  return <Run key={result.fingerprint} result={result} names={names} />;
});
function Run({ result, names }: { result: PvpResult; names: Names }) {
  const { scenario: s, references: refs } = result;
  const [weights, setWeights] = useState(s.objectives);
  const [limit, setLimit] = useState<number | null>(s.max_swaps);
  const [id, setId] = useState("");
  const groups = useMemo(
    () =>
      result.frontiers.map((g) => ({
        ...g,
        points: ranked(g.points, refs, weights),
      })),
    [weights, result, refs],
  );
  const points = groups.find((g) => g.limit === limit)?.points ?? [];
  const p = points.find((p) => p.id === id) ?? points[0];
  const total = activeWeight(refs, weights);
  const keys = Object.keys(refs);

  const [view, setView] = useState<View>("Equipment & switches");
  const equipmentButton = useRef<HTMLButtonElement>(null);
  function viewEquipment() {
    setView("Equipment & switches");
    equipmentButton.current?.focus({ preventScroll: true });
    equipmentButton.current?.scrollIntoView?.({ block: "start" });
  }
  const [page, setPage] = useState(0);
  const changeWeights = (next: Metrics) => {
    setWeights(next);
    setId("");
    setPage(0);
  };
  const modified = keys.some((key) => weights[key] !== s.objectives[key]);
  return (
    <section className="pvp-results" aria-label="PvP results">
      <section className="panel pvp-summary">
        {p ? (
          <Verdict
            point={p}
            rank={points.indexOf(p) + 1}
            count={points.length}
            capacity={28 - s.reserved_supply_slots}
            limit={limit}
          />
        ) : (
          <div role="status">
            <h2>No feasible setup found at this limit</h2>
            <p>
              Choose another action limit or review the inventory reservation
              and equipment locks. The search is bounded.
            </p>
          </div>
        )}
        {!total && p && (
          <p className="notice" role="alert">
            No positive weight on a scoring objective. Ties use switching effort
            and cost.
          </p>
        )}
        <div className="section-title">
          <h3 className="eyebrow">Swap efficiency</h3>
          <small className="muted">
            Best score by action limit · {s.max_swaps} requested
            {modified && " · Local weights"}
          </small>
        </div>
        <div
          className="pvp-curve"
          role="group"
          aria-label="Action limit each way"
        >
          {groups.map((g) => {
            const best = g.points[0]?.aggregate_score;
            const label =
              g.limit === null
                ? "Unrestricted"
                : g.limit + (g.limit === 1 ? " action" : " actions");
            return (
              <button
                key={String(g.limit)}
                type="button"
                aria-pressed={g.limit === limit}
                aria-description={
                  best === undefined
                    ? "No setup found"
                    : "Best aggregate score at this action limit"
                }
                onClick={() => {
                  if (limit === g.limit) return;
                  setLimit(g.limit);
                  setId("");
                  setPage(0);
                }}
              >
                <span>{label}</span>
                <b className="numeric">
                  {best === undefined ? "—" : num(best)}
                </b>
                <i style={{ width: (best ?? 0) + "%" }} />
              </button>
            );
          })}
        </div>
        {result.warnings.map((message, i) => (
          <p key={i} className="pvp-warning">
            {message}
          </p>
        ))}
      </section>
      {p && (
        <>
          <div
            className="segmented pvp-views"
            role="group"
            aria-label="Result view"
          >
            {views.map(([name, Icon]) => (
              <button
                key={name}
                ref={
                  name === "Equipment & switches" ? equipmentButton : undefined
                }
                type="button"
                aria-pressed={view === name}
                onClick={() => setView(name)}
              >
                <Icon size={16} aria-hidden="true" />
                {name}
              </button>
            ))}
          </div>
          <div hidden={view !== "Equipment & switches"} className="pvp-pane">
            <PvpEquipment point={p} names={names} result={result} />
          </div>
          <div hidden={view !== "Matchups"} className="pvp-pane">
            <PvpMatchups point={p} result={result} />
          </div>
          <div hidden={view !== "Tradeoffs"} className="pvp-pane">
            <PvpWeights
              point={p}
              refs={refs}
              weights={weights}
              setWeights={changeWeights}
              original={s.objectives}
              total={total}
            />
            <PvpTradeoffs
              viewEquipment={viewEquipment}
              names={names}
              key={String(limit)}
              points={points}
              point={p}
              select={setId}
              keys={keys}
              page={page}
              setPage={setPage}
            />
          </div>
        </>
      )}
      <details className="panel result-context">
        <summary>Run details · {result.model_version}</summary>
        <p>
          Best results within the combinations searched. Unrestricted removes
          only the equipment action cap. Supplies, spell access and activity
          restrictions need separate checks.
        </p>
        <p>Scenario: {result.fingerprint}</p>
        <details>
          <summary>Submitted settings</summary>
          <pre className="fact-json">{JSON.stringify(s, null, 2)}</pre>
        </details>
        <details>
          <summary>Search diagnostics</summary>
          <pre className="fact-json">
            {JSON.stringify(result.diagnostics, null, 2)}
          </pre>
        </details>
      </details>
    </section>
  );
}
