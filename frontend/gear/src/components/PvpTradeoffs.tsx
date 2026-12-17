import { useState } from "react";
import { ObjectiveScatter } from "./ObjectiveScatter";
import { ParallelChart } from "../tradeoff-lab/Charts";
import "../tradeoff-lab/lab.css";
import type { Metrics, Names, Point } from "./PvpResults";
import { pvpLabel as pretty, formatPvpNumber as num } from "./pvpLabels";
import { formatProbability as pct } from "./probabilityFormat";

const probability = (key: string) =>
  key === "freeze" || key === "ko" || key.includes("accuracy");
const display = (key: string, v: number) =>
  probability(key) ? pct(v) : num(v);
const pageSize = 20;

function axisLabel(id: string) {
  if (!id.startsWith("defence_roll:")) return pretty(id);
  const [, method, styles] = id.split(":");
  return (
    (method === "minimum" ? "Min " : "Mean ") +
    styles
      .split("+")
      .map((style) => pretty(style).slice(0, 3))
      .join("/")
  );
}

export function PvpWeights({
  point: p,
  refs,
  weights,
  setWeights,
  original,
  total,
}: {
  point: Point;
  refs: Metrics;
  weights: Metrics;
  setWeights: (weights: Metrics) => void;
  original: Metrics;
  total: number;
}) {
  const keys = Object.keys(refs);
  return (
    <section className="panel pvp-weights">
      <div className="section-title">
        <h2>Score breakdown</h2>
        <button type="button" onClick={() => setWeights(original)}>
          Restore run weights
        </button>
      </div>
      <p className="muted">
        Weights here only rerank the setups found in this run. Each value is
        compared with the best found without an action limit. Edit objectives in
        settings to change the next search.
      </p>
      <div
        className="pvp-scroll"
        tabIndex={0}
        role="region"
        aria-label="Objective weights"
      >
        <table aria-label="Score breakdown">
          <thead>
            <tr>
              <th>Objective</th>
              <th>Weight</th>
              <th>Value</th>
              <th>Run best</th>
              <th>Relative</th>
              <th>Points</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const raw = p.objective_values[k],
                ref = refs[k];
              return (
                <tr key={k}>
                  <th>{pretty(k)}</th>
                  <td>
                    <input
                      aria-label={"Reweight " + pretty(k)}
                      type="number"
                      min={0}
                      max={1000000}
                      step="any"
                      value={weights[k] ?? 0}
                      onChange={(e) => {
                        setWeights({
                          ...weights,
                          [k]: Math.min(
                            1000000,
                            Math.max(0, Number(e.target.value)),
                          ),
                        });
                      }}
                    />
                  </td>
                  <td>{display(k, raw)}</td>
                  <td>{display(k, ref)}</td>
                  <td>{ref > 0 ? pct(raw / ref) : "Excluded"}</td>
                  <td>
                    {ref > 0 && total
                      ? num((((100 * raw) / ref) * (weights[k] || 0)) / total)
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export function PvpTradeoffs({
  viewEquipment,
  points,
  point,
  select,
  keys,
  names,
  page,
  setPage,
}: {
  viewEquipment: () => void;
  points: Point[];
  point: Point;
  select: (id: string) => void;
  keys: string[];
  names: Names;
  page: number;
  setPage: (page: number) => void;
}) {
  const [parallel, setParallel] = useState(false);
  const [pinned, pin] = useState<string>();
  const base = points.find((p) => p.id === pinned);
  const axes = [...keys, "aggregate"].map((id) => ({
    id,
    label: pretty(id),
    unit: probability(id) ? "probability" : undefined,
  }));
  const offset = page * pageSize;
  const plotted = points.map((p) => ({
    ...p,
    objective_values: { ...p.objective_values, aggregate: p.aggregate_score },
  }));
  function reveal(id: string) {
    const index = points.findIndex((row) => row.id === id);
    if (index < 0) return;
    setPage(Math.floor(index / pageSize));
    select(id);
  }
  const item = (id: number) => (id ? (names[id] ?? "Item " + id) : "Empty");
  return (
    <section className="panel pvp-tradeoffs">
      <div className="section-title">
        <h2>
          Tradeoff Lab · {points.length} Pareto{" "}
          {points.length === 1 ? "setup" : "setups"}
        </h2>
        <div className="button-row">
          <button
            type="button"
            aria-pressed={parallel}
            onClick={() => setParallel(!parallel)}
          >
            Parallel coordinates
          </button>
          <button
            type="button"
            aria-pressed={!!base}
            onClick={() => pin(base ? undefined : point.id)}
          >
            {base ? "Remove pin" : "Pin for comparison"}
          </button>
        </div>
      </div>
      {base && (
        <div className="raised pvp-pinned" aria-live="polite">
          <h4>Pinned → selected</h4>
          {keys.map((k) => (
            <p key={k}>
              {pretty(k)} · {display(k, base.objective_values[k])} →{" "}
              {display(k, point.objective_values[k])}
            </p>
          ))}
          {Object.entries(base.loadouts).map(([r, l]) => {
            const a = l.equipment,
              b = point.loadouts[r].equipment;
            return Array.from(new Set([...Object.keys(a), ...Object.keys(b)]))
              .filter((k) => a[k] !== b[k])
              .map((k) => (
                <p key={r + k}>
                  {pretty(r)} · {k} · {item(a[k])} → {item(b[k])}
                </p>
              ));
          })}
        </div>
      )}
      {parallel ? (
        <div
          className="tradeoff-lab pvp-scroll"
          tabIndex={0}
          role="region"
          aria-label="Compare objectives"
        >
          <ParallelChart
            describePoints
            minAxisGap={175}
            metrics={axes.map((a) => ({
              ...a,
              key: a.id,
              shortLabel: axisLabel(a.id),
            }))}
            points={plotted.map((p, i) => ({
              id: p.id,
              label: "Setup " + (i + 1),
              dps: p.score,
              values: p.objective_values,
              costGp: p.purchase_cost_gp,
              defence: NaN,
              prayer: NaN,
              attackType: "",
              stance: "",
              equipment: [],
              potions: [],
            }))}
            selectedId={point.id}
            onSelect={reveal}
          />
        </div>
      ) : (
        <ObjectiveScatter
          points={plotted}
          axes={axes}
          selectedId={point.id}
          onSelect={reveal}
        />
      )}
      <div className="section-title pvp-current">
        <span className="numeric" aria-live="polite">
          Setup {points.indexOf(point) + 1} · {num(point.aggregate_score)} / 100
        </span>
        <button type="button" onClick={viewEquipment}>
          View selected equipment
        </button>
      </div>
      <div
        className="pvp-scroll"
        tabIndex={0}
        role="region"
        aria-label="Ranked setups"
      >
        <table aria-label="Pareto setups">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Aggregate</th>
              {keys.map((k) => (
                <th key={k}>{pretty(k)}</th>
              ))}
              <th>Max actions</th>
              <th>GP</th>
            </tr>
          </thead>
          <tbody>
            {points.slice(offset, offset + pageSize).map((p, i) => (
              <tr key={p.id} data-selected={p.id === point.id}>
                <td>
                  <button
                    type="button"
                    aria-pressed={p.id === point.id}
                    onClick={() => select(p.id)}
                  >
                    Setup {offset + i + 1}
                  </button>
                </td>
                <td>{num(p.aggregate_score)}</td>
                {keys.map((k) => (
                  <td key={k}>{display(k, p.objective_values[k])}</td>
                ))}
                <td>{p.maximum_actions}</td>
                <td>{num(p.purchase_cost_gp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {points.length > pageSize && (
        <div className="button-row">
          <span className="muted numeric">
            {offset + 1}–{Math.min(offset + pageSize, points.length)} of{" "}
            {points.length}
          </span>
          <button
            type="button"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            Previous setups
          </button>
          <button
            type="button"
            disabled={offset + pageSize >= points.length}
            onClick={() => setPage(page + 1)}
          >
            Next setups
          </button>
        </div>
      )}
    </section>
  );
}
