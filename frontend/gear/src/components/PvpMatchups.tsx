import { useId, useState, type ReactNode } from "react";
import type { Point, PvpResult } from "./PvpResults";
import { formatProbability as pct } from "./probabilityFormat";
import { formatPvpNumber as formatNumber, pvpLabel } from "./pvpLabels";
import "./PvpMatchups.css";

type Attack = Point["loadouts"][string];
type Matchup = Attack["matchups"][number];
type Performance = Pick<Matchup, "dps" | "damage" | "accuracy" | "freeze">;

function weightedAverage(rows: Matchup[]): Performance {
  const mean = (key: keyof Performance) =>
    rows.reduce((sum, row) => sum + row[key] * row.weight, 0);
  return {
    dps: mean("dps"),
    damage: mean("damage"),
    accuracy: mean("accuracy"),
    freeze: mean("freeze"),
  };
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="numeric">{value}</dd>
    </div>
  );
}

function AttackStats({
  role,
  attack,
  freeze,
  index,
}: {
  role: string;
  attack: Attack;
  freeze: boolean;
  index?: number;
}) {
  const opponent = index === undefined ? undefined : attack.matchups[index];
  const row = opponent ?? weightedAverage(attack.matchups);
  const chance = role === "magic" && freeze ? row.freeze : null;
  const special = role === "spec";
  return (
    <div className="pvp-attack-stats" role="group" aria-label={pvpLabel(role)}>
      <strong>{pvpLabel(role)}</strong>
      <dl>
        <Metric
          label={special ? "Expected spec damage" : "DPS"}
          value={formatNumber(special ? row.damage : row.dps)}
        />
        <Metric label="Accuracy" value={pct(row.accuracy)} />
        {opponent && (
          <Metric label="Maximum hit" value={formatNumber(opponent.max_hit)} />
        )}
        {chance != null && <Metric label="Freeze chance" value={pct(chance)} />}
      </dl>
      {opponent && chance != null && (
        <small>
          {chance ? formatNumber(1 / chance) : "∞"} casts on average ·{" "}
          {pct(chance * (2 - chance))} within two casts
        </small>
      )}
    </div>
  );
}

function KoChart({
  curve,
  hp,
  threshold,
}: {
  curve: number[];
  hp: number;
  threshold: number;
}) {
  const x = (v: number) => 6 + (v - 1) * 5;
  const y = (v: number) => 112 - v * 104;
  return (
    <div className="pvp-ko-chart">
      <div className="numeric" aria-hidden="true">
        <span>100%</span>
        <span>50%</span>
        <span>0%</span>
      </div>
      <svg
        viewBox="0 0 502 120"
        role="img"
        aria-label="KO probability from 1 to 99 HP"
      >
        {[0, 0.5, 1].map((v) => (
          <line
            key={v}
            x1="6"
            x2="496"
            y1={y(v)}
            y2={y(v)}
            stroke="var(--color-outline)"
          />
        ))}
        <line
          x1={x(threshold)}
          x2={x(threshold)}
          y1="8"
          y2="112"
          stroke="var(--color-on-surface-variant)"
          strokeDasharray="4 3"
        />
        <polyline
          points={curve.map((v, i) => x(i + 1) + "," + y(v)).join(" ")}
          fill="none"
          stroke="var(--color-secondary)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        <circle
          r="5"
          fill="var(--color-primary)"
          cx={x(hp)}
          cy={y(curve[hp - 1])}
        />
      </svg>
    </div>
  );
}

function KoInspector({
  point,
  scenario,
}: {
  point: Point;
  scenario: PvpResult["scenario"];
}) {
  const [hp, setHp] = useState(scenario.ko_hp);
  const sliderId = useId();
  const value = hp + " HP · " + pct(point.ko_curve[hp - 1]);
  const opener =
    scenario.opener === "weighted"
      ? "Style-weighted"
      : pvpLabel(scenario.opener);
  return (
    <section className="panel pvp-ko">
      <div>
        <h2>KO probability</h2>
        <p>
          {opener} opener and one special against the same opponent, assuming no
          eating or prayer change.
        </p>
        <strong>Run threshold · {scenario.ko_hp} HP</strong>
        <p>
          The dashed line marks the submitted threshold. Moving the slider
          previews other HP values across the same opponents.
        </p>
      </div>
      <div>
        <div className="section-title">
          <label htmlFor={sliderId}>Inspect KO chance</label>
          <strong className="numeric gold">{value}</strong>
        </div>
        <KoChart curve={point.ko_curve} hp={hp} threshold={scenario.ko_hp} />
        <input
          id={sliderId}
          type="range"
          min={1}
          max={99}
          value={hp}
          aria-valuetext={value}
          onChange={(event) => setHp(event.target.valueAsNumber)}
        />
        <div className="section-title" aria-hidden="true">
          <small>1 HP</small>
          <small>50 HP</small>
          <small>99 HP</small>
        </div>
      </div>
    </section>
  );
}

function OpponentList({
  opponents,
  chances,
  hp,
  stats,
}: {
  opponents: Matchup[];
  chances?: number[];
  hp: number;
  stats: (index: number) => ReactNode;
}) {
  return (
    <section className="panel">
      <h2>Individual opponents</h2>
      {opponents.map((opponent, i) => (
        <details key={i} open={i === 0}>
          <summary>
            <strong>{opponent.name}</strong> · {pct(opponent.weight)} weight
            {chances && (
              <span className="blue">
                KO at {hp} HP · {pct(chances[i])}
              </span>
            )}
          </summary>
          {stats(i)}
        </details>
      ))}
    </section>
  );
}

export function PvpMatchups({
  point,
  result,
}: {
  point: Point;
  result: PvpResult;
}) {
  const { scenario } = result;
  const attacks = Object.entries(point.loadouts).filter(
    ([role]) => role !== "tank",
  );
  const opponents = attacks[0][1].matchups;
  const freeze = Boolean(
    point.loadouts.magic &&
    "freeze" in scenario.objectives &&
    scenario.freeze_spell,
  );
  const combo = Boolean(point.loadouts.spec && point.ko_curve.length);
  const stats = (index?: number) =>
    attacks.map(([role, attack]) => (
      <AttackStats
        key={role}
        role={role}
        attack={attack}
        freeze={freeze}
        index={index}
      />
    ));
  const heading = useId();
  return (
    <div className="pvp-matchups">
      <section className="panel" aria-labelledby={heading}>
        <div className="section-title">
          <h2 id={heading}>Weighted opponent average</h2>
          {combo && (
            <span className="badge">
              KO chance at {scenario.ko_hp} HP ·{" "}
              <strong>{pct(point.ko_curve[scenario.ko_hp - 1])}</strong>
            </span>
          )}
        </div>
        <p>
          Each style uses the submitted opponent weights.
          {point.loadouts.spec &&
            " Spec damage is per activation and accuracy is per hit."}
          {freeze && " Freeze chance assumes an eligible target."}
        </p>
        {stats()}
      </section>
      {combo && (
        <KoInspector
          key={result.fingerprint}
          point={point}
          scenario={scenario}
        />
      )}
      <OpponentList
        opponents={opponents}
        chances={combo ? point.ko_by_target : undefined}
        hp={scenario.ko_hp}
        stats={stats}
      />
    </div>
  );
}
