import { type ReactNode, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRightLeft, Copy, Shield } from "lucide-react";
import {
  slots,
  type Equipment,
  type EquipmentActionDTO,
  type JointTransitionDTO,
  type Slot,
} from "../api/contracts";
import { BankTagExport } from "./BankTagExport";
import { ItemSprite } from "./EquipmentGrid";
import type { Names, Point, PvpResult } from "./PvpResults";
import { pvpLabel } from "./pvpLabels";
import { equipmentFor } from "./resultFormat";
import "./PvpEquipment.css";

type Props = { point: Point; names: Names; result: PvpResult };
type Columns = { roles: string[]; selected: string };
type Selection = {
  attacks: string[];
  selected: string;
  select: (role: string) => void;
};

const itemName = (names: Names, id: number) => names[id] ?? "Item #" + id;
// Minimum width for the slot header and five loadout columns.
const FULL_TABLE_WIDTH = 86 + 5 * 132;

function useCompareAll() {
  const panel = useRef<HTMLElement>(null);
  const [chosen, choose] = useState<boolean>();
  const [fits, setFits] = useState(
    () => !window.matchMedia("(max-width: 700px)").matches,
  );
  useEffect(() => {
    if (!panel.current || typeof ResizeObserver === "undefined") return;
    // The sidebar and settings may narrow the comparison even on a desktop.
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect;
      if (width) setFits(width >= FULL_TABLE_WIDTH);
    });
    observer.observe(panel.current);
    return () => observer.disconnect();
  }, []);
  return { panel, all: chosen ?? fits, choose };
}

function ColumnHeaders({
  roles,
  selected,
  label,
}: Columns & { label: string }) {
  return (
    <thead>
      <tr>
        <th scope="col">{label}</th>
        {roles.map((role) => (
          <th key={role} scope="col" aria-current={role === selected}>
            {pvpLabel(role)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function GearCell({
  gear,
  role,
  slot,
  names,
}: {
  gear: Record<string, Equipment>;
  role: string;
  slot: Slot;
  names: Names;
}) {
  // Sharing is a property of the entire setup, even when comparing only two roles.
  const id = gear[role][slot];
  const shared =
    id !== null &&
    Object.values(gear).some(
      (other) => other !== gear[role] && other[slot] === id,
    );
  const changed = id !== gear.tank[slot];
  return (
    <td className={changed ? "is-changed" : ""}>
      <div className="pvp-worn">
        {id !== null && <ItemSprite id={id} />}
        <div>{id !== null ? itemName(names, id) : "Empty"}</div>
        {(shared || changed) && (
          <div className="pvp-item-markers">
            {shared && (
              <Copy
                role="img"
                aria-label="Shared item"
                className="blue"
                size={13}
              />
            )}
            {changed && (
              <ArrowRightLeft
                role="img"
                aria-label="Different from Tank"
                className="gold"
                size={14}
              />
            )}
          </div>
        )}
      </div>
    </td>
  );
}

function GearTable({
  point,
  names,
  roles,
  changedOnly,
  selected,
}: Pick<Props, "point" | "names"> & Columns & { changedOnly: boolean }) {
  const gear = Object.fromEntries(
    Object.entries(point.loadouts).map(([role, loadout]) => [
      role,
      equipmentFor(loadout.equipment),
    ]),
  );
  const visible = slots.filter(
    (slot) =>
      !changedOnly || roles.some((r) => gear[r][slot] !== gear.tank[slot]),
  );
  return (
    <div
      className="pvp-kit-scroll"
      role="region"
      aria-label="Compare equipment by slot"
      tabIndex={0}
    >
      <table aria-label="Equipment comparison">
        <ColumnHeaders roles={roles} selected={selected} label="Slot" />
        <tbody>
          {visible.length === 0 && (
            <tr>
              <td colSpan={roles.length + 1}>No slots differ from Tank.</td>
            </tr>
          )}
          {visible.map((slot) => (
            <tr key={slot}>
              <th scope="row">{pvpLabel(slot)}</th>
              {roles.map((r) => (
                <GearCell
                  key={r}
                  gear={gear}
                  role={r}
                  slot={slot}
                  names={names}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function combatRows(
  point: Point,
  scenario: PvpResult["scenario"],
  roles: string[],
) {
  const equipment = roles.map((r) => point.loadouts[r]);
  return [
    [
      "Attack",
      ...equipment.map(
        (l) =>
          (l.attack ? pvpLabel(l.attack) : "—") +
          (l.energy > 0 ? " · " + l.energy + "% energy" : ""),
      ),
    ],
    ["Stance", ...equipment.map((l) => pvpLabel(l.stance))],
    [
      "Prayers",
      ...roles.map(
        (r) => scenario.roles[r]?.prayers.map(pvpLabel).join(", ") || "None",
      ),
    ],
    ...Object.keys(point.loadouts.tank.rolls).map((style) => [
      pvpLabel(style) + " roll",
      ...equipment.map((l) => l.rolls[style]?.toLocaleString("en-US") ?? "—"),
    ]),
  ];
}

function CombatDetails({
  point,
  result,
  roles,
  selected,
}: Pick<Props, "point" | "result"> & Columns) {
  const { scenario } = result;
  const rows = combatRows(point, scenario, roles);
  return (
    <details>
      <summary>Combat details and defence rolls</summary>
      <p>
        Tank contributes{" "}
        {scenario.tank_share.toLocaleString("en-US", {
          style: "percent",
          maximumFractionDigits: 2,
        })}{" "}
        of defence. Potions ·{" "}
        {scenario.potions.map(pvpLabel).join(", ") || "None"}
      </p>
      <div
        className="pvp-kit-scroll"
        role="region"
        aria-label="Compare combat details"
        tabIndex={0}
      >
        <table aria-label="Combat details by role">
          <ColumnHeaders roles={roles} selected={selected} label="Metric" />
          <tbody>
            {rows.map(([label, ...values]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {values.map((value, i) => (
                  <td key={roles[i]}>{value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Step({ action, names }: { action: EquipmentActionDTO; names: Names }) {
  const removed = action.automatically_removed.map((id) => itemName(names, id));
  return (
    <li>
      <div className="pvp-worn">
        <ItemSprite id={action.item_id} />
        <div>
          {pvpLabel(action.operation)} {itemName(names, action.item_id)}
          {removed.length > 0 && (
            <small>auto-remove {removed.join(", ")}</small>
          )}
        </div>
      </div>
    </li>
  );
}

function Sequence({
  from,
  to,
  transitions,
  names,
}: {
  from: string;
  to: string;
  transitions: JointTransitionDTO[];
  names: Names;
}) {
  const path = transitions.find(
    (t) => t.from_role === from && t.to_role === to,
  );
  return (
    <div className="setup-card">
      <h3>
        {pvpLabel(from)} → {pvpLabel(to)}
      </h3>
      {!path ? (
        <p>Switch sequence unavailable.</p>
      ) : (
        <>
          <small>
            {path.action_count} {path.action_count === 1 ? "action" : "actions"}{" "}
            · {path.max_gear_inventory_slots} peak gear{" "}
            {path.max_gear_inventory_slots === 1 ? "slot" : "slots"}
          </small>
          {path.actions.length ? (
            <ol>
              {path.actions.map((a, i) => (
                <Step key={i} action={a} names={names} />
              ))}
            </ol>
          ) : (
            <p>No changes</p>
          )}
        </>
      )}
    </div>
  );
}

function SwitchRole({ attacks, selected, select }: Selection) {
  if (attacks.length < 2) return null;
  return (
    <label>
      Switch role
      <select value={selected} onChange={(event) => select(event.target.value)}>
        {attacks.map((r) => (
          <option key={r} value={r}>
            {pvpLabel(r)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Switches({
  point,
  names,
  attacks,
  selected,
  select,
}: Pick<Props, "point" | "names"> & Selection) {
  return (
    <section className="panel pvp-switches" aria-label="Switches" tabIndex={-1}>
      <div className="section-title">
        <h2>
          <ArrowRightLeft size={18} aria-hidden="true" />
          Switches
        </h2>
        <SwitchRole attacks={attacks} selected={selected} select={select} />
      </div>
      <p>
        Follow the steps in order. Each direction has its own action limit.
        Spell, prayer and attack inputs are additional.
      </p>
      <div className="pvp-sequences">
        <Sequence
          from="tank"
          to={selected}
          transitions={point.transitions}
          names={names}
        />
        <Sequence
          from={selected}
          to="tank"
          transitions={point.transitions}
          names={names}
        />
      </div>
    </section>
  );
}

function ComparisonHeading({
  children,
  multiple,
  all,
  choose,
  changedOnly,
  setChanged,
}: {
  children: ReactNode;
  multiple: boolean;
  all: boolean;
  choose: (next: boolean) => void;
  changedOnly: boolean;
  setChanged: (next: boolean) => void;
}) {
  return (
    <div className="section-title">
      <h2>
        <Shield size={18} aria-hidden="true" />
        Equipment
      </h2>
      <div className="button-row">
        {multiple && (
          <label className="check">
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => choose(e.target.checked)}
            />
            Compare all sets
          </label>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={changedOnly}
            onChange={(e) => setChanged(e.target.checked)}
          />
          Changed slots only
        </label>
      </div>
      {children}
    </div>
  );
}

function RoleControls({
  attacks,
  selected,
  select,
  transitions,
}: Selection & Pick<Point, "transitions">) {
  const out = transitions.find(
    (t) => t.from_role === "tank" && t.to_role === selected,
  );
  const back = transitions.find(
    (t) => t.to_role === "tank" && t.from_role === selected,
  );
  return (
    <>
      {attacks.length > 1 && (
        <div
          className="segmented"
          role="group"
          aria-label="Attack set for switches"
        >
          {attacks.map((r) => (
            <button
              type="button"
              key={r}
              aria-pressed={selected === r}
              onClick={() => select(r)}
            >
              {pvpLabel(r)}
            </button>
          ))}
        </div>
      )}
      <div className="pvp-kit-key">
        <button
          type="button"
          onClick={(event) => {
            const target = event.currentTarget
              .closest(".pvp-equipment")
              ?.querySelector<HTMLElement>(".pvp-switches");
            target?.focus({ preventScroll: true });
            target?.scrollIntoView?.({ block: "start" });
          }}
        >
          <ArrowDown size={14} aria-hidden="true" />
          {pvpLabel(selected)} switches
          {out && back
            ? " · " + out.action_count + " out / " + back.action_count + " back"
            : ""}
        </button>
        <small>
          <Copy className="blue" size={13} aria-hidden="true" /> Shared item
        </small>
        <small>
          <ArrowRightLeft className="gold" size={14} aria-hidden="true" />{" "}
          Different from Tank
        </small>
      </div>
    </>
  );
}

function Comparison({
  point,
  names,
  result,
  attacks,
  selected,
  select,
}: Props & Selection) {
  const { panel, all, choose } = useCompareAll();
  const [changedOnly, setChanged] = useState(false);
  const roles = ["tank", ...(all ? attacks : [selected])];
  const bankEquipment = (role: string) =>
    equipmentFor(
      point.loadouts[role].equipment,
      (id) => result.inventory_form_ids?.[id],
    );
  return (
    <section ref={panel} className="panel pvp-kit" aria-label="Equipment">
      <ComparisonHeading
        multiple={attacks.length > 1}
        all={all}
        choose={choose}
        changedOnly={changedOnly}
        setChanged={setChanged}
      >
        <BankTagExport
          key={point.id}
          name="Full tribrid setup"
          equipment={bankEquipment("tank")}
          switchSets={attacks.map(bankEquipment)}
        />
      </ComparisonHeading>
      <RoleControls
        attacks={attacks}
        selected={selected}
        select={select}
        transitions={point.transitions}
      />
      <GearTable
        point={point}
        names={names}
        roles={roles}
        changedOnly={changedOnly}
        selected={selected}
      />
      <CombatDetails
        point={point}
        result={result}
        roles={roles}
        selected={selected}
      />
    </section>
  );
}

export function PvpEquipment({ point, names, result }: Props) {
  const attacks = ["melee", "ranged", "magic", "spec"].filter(
    (r) => point.loadouts[r],
  );
  const [role, select] = useState(attacks[0]);
  const selected = attacks.includes(role) ? role : attacks[0];
  const selection = { attacks, selected, select };
  return (
    <div className="pvp-equipment">
      <Comparison point={point} names={names} result={result} {...selection} />
      <Switches point={point} names={names} {...selection} />
    </div>
  );
}
