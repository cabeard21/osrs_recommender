import { canonicalObjectives, legacyObjectives } from "../api/objectives";
import { optimizationRequest } from "../api/optimizationRequest";
import type {
  Draft,
  GearContext,
  OptimizationReply,
  OptimizationProgress,
  Scenario,
  Slot,
  Trial,
  Equipment,
  Workspace,
  Solution,
} from "../api/contracts";
import {
  secondaryPriorities,
  migrateSecondaryPriority,
} from "../api/secondaryPriorities";
import {
  emptyCombatOptionGroups,
  selectedCombatOptions,
  potionCombatContext,
} from "../api/combatOptions";
import type { SavedResult, SavedResults } from "./resultStorage";
import {
  fixedTrip,
  limitTripLoss,
  DEFAULT_WILDERNESS_SPELL_CASTS,
  MAX_WILDERNESS_SPELL_CASTS,
  isWildernessDeathSettings,
  wildernessMayUseMagic,
} from "../api/wilderness";
import { MAX_BUDGET_GP } from "./budget";
import { archiveRunId } from "./resultSelection";
import {
  activeTimeWeight,
  fightDuration,
  integer,
  maxEquipmentActions,
  normalizeTarget,
  reservedSupplySlots,
  validationMessage,
} from "./setupValidation";
function validMinimumRange(value: unknown) {
  return (
    value === undefined ||
    (typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 2 &&
      value <= 10)
  );
}
const EMPTY_GROUP_NOUNS = {
  attack_types: "attack type",
  stances: "stance",
  spells: "spell",
} as const;
export const newRole = (index: number) => ({
  onSlayerTask: false,
  safeSpotting: false,
  minimumAttackRange: 2,
  fightDurationSeconds: "60",
  markOfDarkness: false,
  id: `role-${index}`,
  name: `Configuration ${index}`,
  style: (index === 2 ? "ranged" : "melee") as "melee" | "ranged" | "magic",
  attackType: "slash" as const,
  stance: "accurate",
  spell: "fire_strike",
  weight: "1",
  locks: {},
});
export const newDraft = (): Draft => ({
  fireTomePages: "burnt",
  includeUntradeables: false,
  supportPolicy: "community_best_effort",
  secondaryPriority: "default",
  optimizationMode: "fast",
  target: "Custom ordinary-attack target",
  defence: "1",
  budget: "0",
  wildernessRiskBudget: "0",
  wildernessLimitLoss: false,
  wildernessSpellCasts: String(DEFAULT_WILDERNESS_SPELL_CASTS),
  mode: "usable",
  roles: [newRole(1)],
  maxActions: "8",
  supplies: "12",
  topology: "base",
  baseRole: "role-1",
  exclusions: [],
  assumptions: { attack: "", quest: false, acquired: "" },
});
const GP_MULTIPLIERS: Record<string, number> = {
  k: 1_000,
  m: 1_000_000,
  b: 1_000_000_000,
};
/** Expands `10m`, `500k`, `1.5b` and `1,000`; anything else is returned as typed. */
export function parseGp(value: string): string {
  const match = /^\s*([\d,]*\.?\d+)\s*([kmb])?\s*$/i.exec(value);
  if (!match) return value;
  const amount = Number(match[1].replaceAll(",", ""));
  const suffix = match[2]?.toLowerCase();
  if (!suffix) return Number.isInteger(amount) ? String(amount) : value;
  return String(Math.round(amount * GP_MULTIPLIERS[suffix]));
}
function plannedWildernessCasts(draft: Draft) {
  if (!fixedTrip(draft) && !wildernessMayUseMagic(draft.roles))
    return DEFAULT_WILDERNESS_SPELL_CASTS;
  return integer(
    draft.wildernessSpellCasts ?? String(DEFAULT_WILDERNESS_SPELL_CASTS),
    fixedTrip(draft)
      ? "Attacks per combat setup"
      : "Casts to pack per Magic setup",
    1,
    MAX_WILDERNESS_SPELL_CASTS,
  );
}
function parseAcquiredIds(acquired: string) {
  return acquired.trim()
    ? acquired
        .split(",")
        .map((v) => integer(v.trim(), "Assumed item ID", 1, 100000))
    : [];
}
function parseSkillLevels(skillLevels: string | undefined) {
  const skills: Record<string, number> = {};
  for (const entry of (skillLevels ?? "").split(",").filter((v) => v.trim())) {
    const [skill, level, extra] = entry.trim().split("=");
    if (!skill || !level || extra)
      throw new Error("Assumed skills use skill=level, separated by commas.");
    skills[skill.trim()] = integer(level.trim(), "Assumed skill", 1, 99);
  }
  return skills;
}
export type DraftFieldErrors = Partial<
  Record<
    | "budget"
    | "wildernessRiskBudget"
    | "wildernessSpellCasts"
    | "defence"
    | "supplies"
    | "attack"
    | "skillLevels"
    | "acquired",
    string
  >
>;
/** Per-field messages for inline display. `normalize` still blocks submission. */
export function draftFieldErrors(draft: Draft): DraftFieldErrors {
  const checks: Record<keyof DraftFieldErrors, () => unknown> = {
    budget: () => integer(parseGp(draft.budget), "Budget", 0, MAX_BUDGET_GP),
    wildernessRiskBudget: () =>
      draft.wilderness &&
      (!fixedTrip(draft) || limitTripLoss(draft)) &&
      integer(
        parseGp(draft.wildernessRiskBudget ?? "0"),
        "Max Wilderness gear loss",
        0,
        MAX_BUDGET_GP,
      ),
    wildernessSpellCasts: () =>
      draft.wilderness && plannedWildernessCasts(draft),
    defence: () => integer(draft.defence, "Target defence", 0, 10000),
    supplies: () => reservedSupplySlots(draft.supplies),
    attack: () =>
      draft.assumptions.attack &&
      integer(draft.assumptions.attack, "Assumed Attack", 1, 99),
    skillLevels: () => parseSkillLevels(draft.assumptions.skillLevels),
    acquired: () => parseAcquiredIds(draft.assumptions.acquired),
  };
  return Object.fromEntries(
    Object.entries(checks).flatMap(([field, check]) => {
      const message = validationMessage(check);
      return message ? [[field, message]] : [];
    }),
  );
}
export function normalize(
  draft: Draft,
  snapshotId: string,
  live = false,
  context: GearContext | null = null,
): Scenario {
  if (
    draft.wilderness !== undefined &&
    !isWildernessDeathSettings(draft.wilderness)
  )
    throw new Error("Choose valid Wilderness death settings.");
  if (!["burnt", "searing"].includes(draft.fireTomePages ?? "burnt"))
    throw new Error("Choose valid Tome of Fire pages.");
  if (
    !["verified_only", "community_best_effort"].includes(
      draft.supportPolicy ?? "community_best_effort",
    )
  )
    throw new Error("Choose a valid equipment support policy.");
  if (
    !secondaryPriorities.some(
      ([priority]) => priority === (draft.secondaryPriority ?? "default"),
    )
  )
    throw new Error("Choose a valid tradeoff metric.");
  if (fixedTrip(draft) && !draft.wilderness)
    throw new Error("Enable Wilderness to optimize loss if PK’d.");
  if (draft.objectives !== undefined) canonicalObjectives(draft.objectives);
  if (!["fast", "thorough"].includes(draft.optimizationMode ?? "fast"))
    throw new Error("Choose Fast or Thorough optimization.");
  const charging = draft.crystalHalberdCharging;
  if (
    charging &&
    (!["auto", "coins", "shards"].includes(charging.method) ||
      ![750000, 600000, 450000, 300000, 150000].includes(
        charging.coin_recharge_cost_gp,
      ) ||
      (charging.shard_value_gp !== null &&
        (!Number.isFinite(charging.shard_value_gp) ||
          charging.shard_value_gp < 0)))
  )
    throw new Error("Choose valid crystal halberd charging settings.");
  const validateSusceptibility = (
    target: import("../api/contracts").CombatTarget | undefined,
  ) => {
    for (const key of [
      "poison_susceptibility",
      "venom_susceptibility",
    ] as const)
      if (
        target?.[key] !== undefined &&
        !["susceptible", "immune", "unknown"].includes(target[key]!)
      )
        throw new Error("Choose valid target poison and venom susceptibility.");
  };
  // Multi can retain a stale Single snapshot after every role has its own target.
  const independentTargets =
    draft.roles.length > 1 && draft.roles.every((r) => r.combatTarget);
  if (!independentTargets) validateSusceptibility(draft.combatTarget);
  for (const role of draft.roles) {
    validateSusceptibility(role.combatTarget);
    if (
      role.safeSpotting !== undefined &&
      typeof role.safeSpotting !== "boolean"
    )
      throw new Error("Choose a valid safe spotting setting.");
    if (!validMinimumRange(role.minimumAttackRange))
      throw new Error("Choose a minimum attack range from 2 to 10 tiles.");
    fightDuration(role.fightDurationSeconds);
    if (role.utility && role.safeSpotting)
      throw new Error("Safe spotting requires a scored combat configuration.");
    if (
      role.onSlayerTask !== undefined &&
      typeof role.onSlayerTask !== "boolean"
    )
      throw new Error("Choose a valid Slayer task setting.");
    if (
      role.markOfDarkness !== undefined &&
      typeof role.markOfDarkness !== "boolean"
    )
      throw new Error("Choose a valid Mark of Darkness setting.");
    if (!role.autoDiscipline) continue;
    if (role.utility)
      throw new Error("Auto requires an ordinary combat configuration.");
    const disciplines = role.allowedDisciplines ?? ["melee", "ranged", "magic"];
    if (
      !disciplines.length ||
      new Set(disciplines).size !== disciplines.length ||
      disciplines.some((d) => !["melee", "ranged", "magic"].includes(d))
    )
      throw new Error("Choose at least one valid combat discipline.");
    if (role.combatOptionOptimization === false)
      throw new Error("Auto requires combat option optimization.");
  }
  const roles = draft.roles.map((r) => {
    const role = {
      ...structuredClone(r),
      onSlayerTask: r.onSlayerTask ?? false,
      safeSpotting: r.safeSpotting ?? false,
      minimumAttackRange: r.safeSpotting ? (r.minimumAttackRange ?? 2) : 2,
      fightDurationSeconds: r.fightDurationSeconds ?? "60",
      markOfDarkness: r.markOfDarkness ?? false,
      weight: activeTimeWeight(r.weight),
    };
    if (draft.roles.length === 1 && draft.targetSelection && !r.combatTarget) {
      role.combatTarget = draft.combatTarget
        ? structuredClone(draft.combatTarget)
        : undefined;
      role.targetSelection = draft.targetSelection;
      role.targetInputs = draft.targetInputs;
    }
    const target = role.combatTarget ?? draft.combatTarget;
    const restrictions = target?.unsupported_mechanics;
    if (Array.isArray(restrictions) && restrictions.length)
      throw new Error(
        `Cannot optimize against ${target!.name}: ${restrictions.join(" ")} Choose a supported NPC target.`,
      );
    if (
      live &&
      context &&
      !role.utility &&
      role.combatOptionOptimization !== false
    ) {
      const options = selectedCombatOptions(
        role,
        potionCombatContext(context, draft.potions),
      );
      if (!options)
        throw new Error(
          "Synced combat options are unavailable. Refresh account context.",
        );
      const [empty] = emptyCombatOptionGroups(
        role,
        potionCombatContext(context, draft.potions),
      );
      if (empty)
        throw new Error(
          `${role.name}: choose at least one ${EMPTY_GROUP_NOUNS[empty]} in Combat Options.`,
        );
      role.combatOptions = options;
    } else {
      delete role.combatOptions;
    }
    if (role.combatTarget) {
      role.combatTarget = normalizeTarget(
        role.combatTarget,
        role.targetInputs,
        role.name,
      );
    }
    return role;
  });
  if (
    roles.length < 1 ||
    roles.length > 4 ||
    new Set(roles.map((r) => r.id)).size !== roles.length
  )
    throw new Error("Configure one through four roles with unique IDs.");
  if (!roles.some((r) => !r.utility && r.weight > 0))
    throw new Error(
      "At least one scored configuration needs a positive active-time weight.",
    );
  const ids = new Set(roles.map((r) => r.id));
  if (!ids.has(draft.baseRole))
    throw new Error("Base configuration must reference a configured role.");
  for (const role of roles) {
    const stances =
      role.style === "melee"
        ? ["accurate", "aggressive", "controlled", "defensive"]
        : role.style === "ranged"
          ? ["accurate", "rapid", "longrange"]
          : ["accurate", "defensive"];
    if (!role.utility && !role.autoDiscipline && !stances.includes(role.stance))
      throw new Error(
        `${role.name} attack stance is unsupported for its discipline.`,
      );
    if (
      role.combatTarget &&
      (!Number.isSafeInteger(role.combatTarget.flat_armour ?? 0) ||
        Math.abs(role.combatTarget.flat_armour ?? 0) > 10000 ||
        [role.combatTarget.defence_level, role.combatTarget.magic_level].some(
          (n) => !Number.isSafeInteger(n) || n < 0 || n > 10000,
        ) ||
        Object.values(role.combatTarget.bonuses).some(
          (n) => !Number.isSafeInteger(n),
        ))
    )
      throw new Error(`${role.name} target configuration is invalid.`);
    if (
      role.utility &&
      (!role.parentRole ||
        !roles.some(
          (r) => r.id === role.parentRole && !r.utility && r.id !== role.id,
        ) ||
        !role.locks.weapon)
    )
      throw new Error(
        "Utility configuration requires an ordinary parent role and a weapon lock.",
      );
    if (
      Object.entries(role.locks).some(
        ([slot, id]) =>
          slot in (draft.globalLocks ?? {}) &&
          draft.globalLocks?.[slot as Slot] !== id,
      )
    )
      throw new Error("Conflicting global and role locks.");
  }
  const summaryRole = independentTargets
    ? roles.find((r) => !r.utility)
    : undefined;
  const summaryTarget = summaryRole?.combatTarget;
  const targetName = summaryTarget?.name ?? draft.target;
  if (!targetName.trim() || roles.some((r) => !r.name.trim()))
    throw new Error("Target and configuration names are required.");
  if (
    roles.some((r) =>
      Object.values(r.locks).some(
        (id) => id !== null && draft.exclusions.includes(id),
      ),
    )
  )
    throw new Error(
      "A locked item is excluded. Unlock it or remove the exclusion.",
    );
  if (
    Object.values(draft.globalLocks ?? {}).some(
      (id) => id !== null && id !== undefined && draft.exclusions.includes(id),
    )
  )
    throw new Error("A globally locked item is excluded.");
  const hypothetical =
    draft.assumptions.attack !== "" ||
    draft.assumptions.quest ||
    draft.assumptions.acquired !== "";
  if (hypothetical && draft.mode !== "future")
    throw new Error("Select hypothetical access to submit assumptions.");
  const assumed = parseAcquiredIds(draft.assumptions.acquired);
  const skills = parseSkillLevels(draft.assumptions.skillLevels);
  const quests = (draft.assumptions.completedQuests ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if ((Object.keys(skills).length || quests.length) && draft.mode !== "future")
    throw new Error("Select hypothetical access to submit assumptions.");
  if (
    draft.wilderness?.protect_item &&
    context?.live &&
    (skills.prayer ?? context.live.account?.skills.prayer?.level ?? 0) < 25
  )
    throw new Error("Protect Item requires level 25 Prayer.");
  if (
    draft.exclusions.length > 500 ||
    draft.exclusions.some((id) => !Number.isSafeInteger(id) || id <= 0)
  )
    throw new Error(
      "Exclusions require at most 500 positive physical item IDs.",
    );
  if (live && draft.assumptions.quest)
    throw new Error(
      "Replace the restored demo quest assumption with explicit quest IDs.",
    );
  const edges: [string, string][] =
    draft.topology === "base"
      ? roles
          .filter((r) => r.id !== draft.baseRole && !r.utility)
          .flatMap(
            (r) =>
              [
                [draft.baseRole, r.id],
                [r.id, draft.baseRole],
              ] as [string, string][],
          )
      : draft.topology === "explicit"
        ? structuredClone(draft.transitions ?? [])
        : [];
  const ordered =
    draft.topology === "ordered"
      ? [...(draft.orderedRoles ?? roles.map((r) => r.id))]
      : [];
  if (
    edges.length > 16 ||
    edges.some(([a, b]) => !ids.has(a) || !ids.has(b) || a === b)
  )
    throw new Error(
      "Directed transitions must reference different configured roles (maximum 16).",
    );
  if (draft.topology === "explicit" && !edges.length)
    throw new Error("Choose at least one directed transition.");
  if (
    ordered.length > 100 ||
    (draft.topology === "ordered" && ordered.length < 2) ||
    ordered.some((id) => !ids.has(id))
  )
    throw new Error(
      "Ordered phases must reference configured roles, with two through 100 phases.",
    );
  return {
    objective: "weighted_dps",
    request: {
      crystal_halberd_charging: draft.crystalHalberdCharging,
      fire_tome_pages: draft.fireTomePages ?? "burnt",
      support_policy: draft.supportPolicy ?? "community_best_effort",
      potions: draft.potions ?? {
        mode: "disabled",
        allowed_ids: [],
        selected_ids: [],
      },
      ...(draft.objectives !== undefined || live
        ? {
            objectives: canonicalObjectives(
              draft.objectives ?? legacyObjectives(draft.secondaryPriority),
            ),
            secondary_priority: "default" as const,
          }
        : { secondary_priority: draft.secondaryPriority ?? "default" }),
      max_dps_loss_pct: 100,
      optimization_mode: draft.optimizationMode ?? "fast",
      roles,
      target: {
        name: targetName,
        selection: summaryRole
          ? summaryRole.targetSelection
          : draft.targetSelection,
        defence:
          summaryTarget?.defence_level ??
          integer(draft.defence, "Target defence", 0, 10000),
        ...(draft.combatTarget
          ? {
              definition:
                summaryTarget ??
                normalizeTarget(draft.combatTarget, draft.targetInputs),
            }
          : {}),
      },
      budget_gp: integer(parseGp(draft.budget), "Budget", 0, MAX_BUDGET_GP),
      ...(draft.wilderness
        ? {
            wilderness: {
              ...draft.wilderness,
              ...(!fixedTrip(draft) || limitTripLoss(draft)
                ? {
                    max_loss_gp: integer(
                      parseGp(draft.wildernessRiskBudget ?? "0"),
                      "Max Wilderness gear loss",
                      0,
                      MAX_BUDGET_GP,
                    ),
                  }
                : {}),
              ...(fixedTrip(draft)
                ? { attacks_per_setup: plannedWildernessCasts(draft) }
                : { spell_casts: plannedWildernessCasts(draft) }),
            },
          }
        : {}),
      mode: draft.mode,
      include_untradeables: draft.includeUntradeables ?? false,
      max_swaps: maxEquipmentActions(draft.maxActions),
      reserved_supply_slots: reservedSupplySlots(draft.supplies),
      transitions: edges,
      base_role: draft.baseRole,
      locks: structuredClone(draft.globalLocks ?? {}),
      ...(ordered.length ? { ordered_roles: ordered, loop: !!draft.loop } : {}),
      excluded_item_ids: [...draft.exclusions],
      skill_overrides: draft.assumptions.attack
        ? {
            ...skills,
            attack: integer(draft.assumptions.attack, "Assumed Attack", 1, 99),
          }
        : skills,
      quest_overrides: {
        ...Object.fromEntries(quests.map((id) => [id, "complete"])),
        ...(draft.assumptions.quest ? { "fixture-quest": "complete" } : {}),
      },
      assumed_item_ids: assumed,
      expected_snapshot_id: snapshotId,
    },
  };
}
export interface OptimizationAttempt {
  playerId: string;
  snapshotId: string;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "succeeded" | "failed" | "cancelled";
  progressId: string | null;
  progress: OptimizationProgress | null;
  error: { code: string; message: string } | null;
  retryCount: number;
}
export interface WorkspaceState {
  objectiveSwapLimit?: number | null;
  objectiveGroupId?: string;
  draft: Draft;
  acceptedDraft?: Draft;
  resultPlayerId?: string;
  attempt: OptimizationAttempt | null;
  revision: number;
  submitted: Scenario | null;
  result: OptimizationReply | null;
  previous: OptimizationReply | null;
  trial: Trial | null;
  trialGeneration: number;
  trialPending: boolean;
  trialError: string | null;
  trialRequest: {
    equipment: Equipment;
    resultFingerprint: string;
    solutionId: string;
    roleId: string;
    slot: Slot | null;
    revision: number;
  } | null;
  generation: number;
  selectionRevision: number;
  pending: boolean;
  error: string | null;
  errorIsValidation: boolean;
  runNotice: string | null;
  draftChanged: boolean;
  contextStale: boolean;
  outdated: boolean;
  activeRole: string;
  slot: Slot | null;
  solutionId: string;
  selectedTransition: string;
}
const workspace = (): WorkspaceState => ({
  draft: newDraft(),
  revision: 0,
  submitted: null,
  attempt: null,
  result: null,
  previous: null,
  trial: null,
  trialGeneration: 0,
  trialPending: false,
  trialError: null,
  trialRequest: null,
  generation: 0,
  selectionRevision: 0,
  pending: false,
  error: null,
  errorIsValidation: false,
  runNotice: null,
  draftChanged: false,
  contextStale: false,
  outdated: false,
  activeRole: "role-1",
  slot: null,
  solutionId: "best-found",
  selectedTransition: "",
});
export interface State {
  context: GearContext | null;
  mode: Workspace;
  multiSeeded: boolean;
  single: WorkspaceState;
  multi: WorkspaceState;
}
export const initialState = (): State => ({
  context: null,
  mode: "single",
  multiSeeded: false,
  single: workspace(),
  multi: workspace(),
});
export type Action =
  | {
      type: "objective-select";
      mode: Workspace;
      fingerprint: string;
      runId?: string;
      groupId?: string;
      selectionRevision?: number;
      solution: Solution;
      swapLimit: number | null;
    }
  | { type: "context"; context: GearContext }
  | { type: "navigate"; mode: Workspace }
  | { type: "use-single-in-multi" }
  | {
      type: "restore";
      drafts: { single: Draft; multi: Draft; multiSeeded: boolean };
    }
  | { type: "restore-results"; results: SavedResults }
  | { type: "edit"; mode: Workspace; draft: Draft; at?: string }
  | {
      type: "start";
      mode: Workspace;
      scenario: Scenario;
      generation: number;
      attempt?: OptimizationAttempt;
    }
  | {
      type: "progress";
      mode: Workspace;
      generation: number;
      progressId: string | null;
      progress: OptimizationProgress;
    }
  | {
      type: "success";
      at?: string;
      mode: Workspace;
      generation: number;
      result: OptimizationReply;
      submittedDraft?: Draft;
      inspectorSlot?: Slot | null;
    }
  | {
      type: "error";
      mode: Workspace;
      generation: number;
      error: string;
      validation?: boolean;
      at?: string;
      code?: string;
    }
  | { type: "cancel"; mode: Workspace; at?: string }
  | {
      type: "ui";
      mode: Workspace;
      patch: Partial<
        Pick<
          WorkspaceState,
          "activeRole" | "slot" | "solutionId" | "selectedTransition"
        >
      >;
    }
  | { type: "trial"; mode: Workspace; trial: Trial | null }
  | {
      type: "trial-start";
      mode: Workspace;
      generation: number;
      equipment: Equipment;
    }
  | { type: "trial-success"; mode: Workspace; generation: number; trial: Trial }
  | { type: "trial-error"; mode: Workspace; generation: number; error: string }
  | { type: "trial-cancel"; mode: Workspace };
export function contextIdentity(context: GearContext | null) {
  return JSON.stringify([
    context?.playerId,
    context?.snapshotId,
    context?.live?.catalog_version,
    context?.live?.model_version,
    context?.live?.price_revision,
  ]);
}
function clearedTrial(current: WorkspaceState) {
  return {
    trial: null,
    trialPending: false,
    trialError: null,
    trialRequest: null,
    trialGeneration: current.trialGeneration + 1,
  };
}
function resultIsStale(
  result: OptimizationReply,
  context: GearContext | null,
): boolean {
  if (!context) return true;
  // Historical Wilderness runs may lack a separate cap or loose-rune risk.
  const wilderness = result.scenario.request.wilderness;
  return (
    (!!result.live &&
      result.live.scenario.include_untradeables === undefined) ||
    (wilderness != null &&
      !fixedTrip(result.scenario.request) &&
      wilderness.attacks_per_setup == null &&
      (wilderness.max_loss_gp == null || wilderness.spell_casts == null)) ||
    result.snapshotId !== context.snapshotId ||
    (!!context.live &&
      (result.catalogVersion !== context.live.catalog_version ||
        result.modelVersion !== context.live.model_version ||
        result.priceRevision !== context.live.price_revision))
  );
}

function orderedJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)),
        )
      : entry,
  );
}

function comparableRequest(scenario: Scenario): string {
  const { expected_snapshot_id: _snapshotId, ...request } =
    optimizationRequest(scenario);
  return orderedJson({
    ...request,
    excluded_item_ids: request.excluded_item_ids?.slice().sort((a, b) => a - b),
    assumed_item_ids: request.assumed_item_ids.slice().sort((a, b) => a - b),
    roleNames: scenario.request.roles.map((role) => role.name),
  });
}

function resultStatus(
  { result, draft, acceptedDraft }: WorkspaceState,
  context: GearContext | null,
) {
  if (!result)
    return { draftChanged: false, contextStale: false, outdated: false };
  const contextStale = !!context && resultIsStale(result, context);
  let draftChanged = false;
  if (!acceptedDraft || orderedJson(draft) !== orderedJson(acceptedDraft)) {
    const normalizeForComparison = (input: Draft) =>
      normalize(input, result.snapshotId, result.source === "live", context);
    try {
      const accepted = acceptedDraft
        ? normalizeForComparison(acceptedDraft)
        : result.scenario;
      draftChanged =
        comparableRequest(normalizeForComparison(draft)) !==
        comparableRequest(accepted);
    } catch {
      draftChanged = true;
    }
  }
  return { draftChanged, contextStale, outdated: draftChanged || contextStale };
}
export function reducer(state: State, action: Action): State {
  const updated = reduceState(state, action);
  if (
    !("mode" in action) ||
    !("at" in action) ||
    !action.at ||
    updated === state
  )
    return updated;
  const run = updated[action.mode];
  const attempt = run.attempt;
  if (run.pending || attempt?.status !== "running") return updated;
  const failed =
    action.type === "error" || (action.type === "success" && !!run.error);
  const status = failed
    ? "failed"
    : action.type === "success"
      ? "succeeded"
      : "cancelled";
  const error = failed
    ? {
        code:
          action.type === "error"
            ? (action.code ?? "optimization_failed")
            : "invalid_response",
        message: run.error!,
      }
    : null;
  return {
    ...updated,
    [action.mode]: {
      ...run,
      attempt: { ...attempt, status, finishedAt: action.at, error },
    },
  };
}
function reduceState(state: State, action: Action): State {
  if (action.type === "restore-results")
    return {
      ...state,
      ...Object.fromEntries(
        (Object.entries(action.results) as [Workspace, SavedResult][])
          .filter(
            ([mode, saved]) =>
              !state[mode].result &&
              !state[mode].pending &&
              !state[mode].attempt &&
              !!state.context &&
              (saved.playerId !== undefined
                ? saved.playerId === state.context.playerId
                : saved.result.snapshotId === state.context.snapshotId),
          )
          .map(([mode, saved]) => {
            const restored = {
              ...state[mode],
              result: saved.result,
              resultPlayerId: state.context!.playerId,
              submitted: saved.result.scenario,
              acceptedDraft: saved.acceptedDraft,
              solutionId: saved.solutionId,
              objectiveGroupId: saved.objectiveGroupId,
              selectionRevision: state[mode].selectionRevision + 1,
              activeRole: saved.result.scenario.request.roles[0].id,
            };
            return [
              mode,
              { ...restored, ...resultStatus(restored, state.context) },
            ];
          }),
      ),
    };
  if (action.type === "context") {
    if (state.context && state.context.playerId !== action.context.playerId) {
      const fresh = initialState();
      return {
        ...fresh,
        context: action.context,
        mode: state.mode,
        single: { ...fresh.single, generation: state.single.generation + 1 },
        multi: { ...fresh.multi, generation: state.multi.generation + 1 },
      };
    }
    return {
      ...state,
      context: action.context,
      ...Object.fromEntries(
        (["single", "multi"] as const).map((mode) => [
          mode,
          {
            ...state[mode],
            ...(state.context &&
            contextIdentity(state.context) !== contextIdentity(action.context)
              ? clearedTrial(state[mode])
              : {}),
            ...resultStatus(state[mode], action.context),
          },
        ]),
      ),
    };
  }
  if (action.type === "use-single-in-multi") {
    const loadout = state.single.result?.solutions.find(
      (s) => s.id === state.single.solutionId,
    )?.loadouts[0];
    if (!loadout) return state;
    const draft = structuredClone(
      state.multiSeeded ? state.multi.draft : state.single.draft,
    );
    const sourceScenario = state.single.result!.scenario.request;
    const sourceRole = sourceScenario.roles[0];
    draft.roles[0] = {
      ...sourceRole,
      autoDiscipline: false,
      allowedDisciplines: undefined,
      style: loadout.discipline ?? sourceRole.style,
      weight: String(state.single.result!.scenario.request.roles[0].weight),
      id: "role-1",
      name: "Single result (locked)",
      locks: structuredClone(loadout.equipment),
      combatTarget: structuredClone(
        sourceRole.combatTarget ??
          sourceScenario.target.definition ?? {
            name: sourceScenario.target.name,
            defence_level: sourceScenario.target.defence,
            magic_level: 1,
            bonuses: {},
          },
      ),
      targetSelection:
        sourceRole.targetSelection ?? sourceScenario.target.selection,
      targetInputs: {},
    };
    if (draft.roles.length === 1) draft.roles.push(newRole(2));
    return {
      ...state,
      mode: "multi",
      multiSeeded: true,
      single: { ...state.single, ...clearedTrial(state.single) },
      multi: {
        ...state.multi,
        draft,
        revision: state.multi.revision + 1,
        generation: state.multi.generation + 1,
        pending: false,
        ...resultStatus({ ...state.multi, draft }, state.context),
        ...clearedTrial(state.multi),
      },
    };
  }
  if (action.type === "restore")
    return {
      ...state,
      single: { ...state.single, draft: action.drafts.single },
      multi: { ...state.multi, draft: action.drafts.multi },
      multiSeeded: action.drafts.multiSeeded,
    };
  if (action.type === "navigate") {
    if (action.mode === "multi" && !state.multiSeeded) {
      const draft = structuredClone(state.single.draft);
      draft.roles.push(newRole(2));
      draft.roles = draft.roles.map((role) => ({
        ...role,
        combatTarget: structuredClone(
          role.combatTarget ??
            draft.combatTarget ?? {
              name: draft.target,
              defence_level: Number(draft.defence),
              magic_level: 1,
              bonuses: {},
            },
        ),
        targetSelection: structuredClone(
          role.targetSelection ?? draft.targetSelection,
        ),
        targetInputs: structuredClone(
          role.targetInputs ??
            draft.targetInputs ?? { defence_level: draft.defence },
        ),
      }));
      delete draft.targetSelection;
      delete draft.targetInputs;
      return {
        ...state,
        mode: "multi",
        multiSeeded: true,
        single: { ...state.single, ...clearedTrial(state.single) },
        multi: { ...state.multi, draft },
      };
    }
    return {
      ...state,
      mode: action.mode,
      [state.mode]: {
        ...state[state.mode],
        ...clearedTrial(state[state.mode]),
      },
    };
  }
  const current = state[action.mode];
  let next = current;
  switch (action.type) {
    case "edit":
      next = {
        ...current,
        draft: structuredClone(action.draft),
        revision: current.revision + 1,
        generation: current.generation + 1,
        pending: false,
        error: null,
        errorIsValidation: false,
        runNotice: current.pending
          ? "Run cancelled because settings changed. Run again when you're ready."
          : current.runNotice,
        ...clearedTrial(current),
      };
      break;
    case "start":
      next = {
        ...current,
        submitted: structuredClone(action.scenario),
        attempt: action.attempt ?? null,
        generation: action.generation,
        pending: true,
        error: null,
        errorIsValidation: false,
        runNotice: null,
        ...clearedTrial(current),
      };
      break;
    case "progress":
      if (
        !current.pending ||
        current.generation !== action.generation ||
        !current.attempt ||
        current.attempt.progressId !== action.progressId
      )
        return state;
      next = {
        ...current,
        attempt: { ...current.attempt, progress: action.progress },
      };
      break;
    case "success":
      if (current.generation !== action.generation || !current.pending)
        return state;
      if (
        (current.submitted?.request.fire_tome_pages ?? "burnt") !==
        (action.result.scenario.request.fire_tome_pages ?? "burnt")
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error: "Tome of Fire pages changed; rerun the selected page mode.",
          },
        };
      if (
        JSON.stringify(
          current.submitted?.request.roles.map((role) => [
            role.id,
            role.onSlayerTask ?? false,
            role.markOfDarkness ?? false,
          ]),
        ) !==
        JSON.stringify(
          action.result.scenario.request.roles.map((role) => [
            role.id,
            role.onSlayerTask ?? false,
            role.markOfDarkness ?? false,
          ]),
        )
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error: current.submitted?.request.roles.some(
              (role, index) =>
                (role.markOfDarkness ?? false) !==
                (action.result.scenario.request.roles[index]?.markOfDarkness ??
                  false),
            )
              ? "Mark of Darkness settings changed; rerun optimization."
              : "Slayer task settings changed; rerun optimization.",
          },
        };
      if (
        JSON.stringify(
          current.submitted?.request.roles.map((role) => [
            role.id,
            role.safeSpotting ?? false,
            role.minimumAttackRange ?? 2,
            role.fightDurationSeconds ?? "60",
          ]),
        ) !==
        JSON.stringify(
          action.result.scenario.request.roles.map((role) => [
            role.id,
            role.safeSpotting ?? false,
            role.minimumAttackRange ?? 2,
            role.fightDurationSeconds ?? "60",
          ]),
        )
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error:
              "Safe spotting or status duration changed; rerun optimization.",
          },
        };
      if (
        JSON.stringify(
          current.submitted?.request.crystal_halberd_charging ?? null,
        ) !==
        JSON.stringify(
          action.result.scenario.request.crystal_halberd_charging ?? null,
        )
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error:
              "Crystal halberd charging settings changed; rerun optimization.",
          },
        };
      if (
        (current.submitted?.request.support_policy ?? "verified_only") !==
        (action.result.scenario.request.support_policy ?? "verified_only")
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error:
              "Equipment support policy changed; rerun the selected policy.",
          },
        };
      if (
        JSON.stringify(current.submitted?.request.objectives ?? null) !==
        JSON.stringify(action.result.scenario.request.objectives ?? null)
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error: "Objectives changed; rerun optimization.",
          },
        };
      if (
        (current.submitted?.request.secondary_priority ?? "default") !==
        (action.result.scenario.request.secondary_priority ?? "default")
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error: "Tradeoff metric changed; rerun the selected priority.",
          },
        };
      if (
        (current.submitted?.request.max_dps_loss_pct ?? 10) !==
        (action.result.scenario.request.max_dps_loss_pct ?? 10)
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error: "DPS loss range changed; rerun optimization.",
          },
        };
      if (
        (current.submitted?.request.optimization_mode ?? "fast") !==
        (action.result.scenario.request.optimization_mode ?? "fast")
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            error: "Optimization mode changed; rerun the selected mode.",
          },
        };
      if (
        current.submitted?.request.expected_snapshot_id !==
        action.result.snapshotId
      )
        return {
          ...state,
          [action.mode]: {
            ...current,
            pending: false,
            outdated: !!current.result,
            error: "The result does not match the submitted account snapshot.",
          },
        };
      next = {
        ...current,
        pending: false,
        acceptedDraft: structuredClone(action.submittedDraft ?? current.draft),
        previous: current.result,
        result: structuredClone(action.result),
        resultPlayerId: current.attempt?.playerId ?? state.context?.playerId,
        submitted: structuredClone(action.result.scenario),
        ...clearedTrial(current),
        solutionId:
          action.result.selectedSolutionId ??
          action.result.solutions[0]?.id ??
          "best-found",
        activeRole: action.result.scenario.request.roles[0].id,
        slot: action.inspectorSlot ?? null,
        objectiveSwapLimit: undefined,
        objectiveGroupId: undefined,
        selectionRevision: current.selectionRevision + 1,
        selectedTransition: "",
      };
      break;
    case "error":
      if (current.generation !== action.generation) return state;
      next = {
        ...current,
        pending: false,
        error: action.error,
        errorIsValidation: !!action.validation,
      };
      break;
    case "cancel":
      next = {
        ...current,
        pending: false,
        generation: current.generation + 1,
        ...clearedTrial(current),
      };
      break;
    case "objective-select":
      if (
        !current.result ||
        current.result.fingerprint !== action.fingerprint ||
        archiveRunId(current.result) !== action.runId ||
        (action.selectionRevision !== undefined &&
          action.selectionRevision !== current.selectionRevision) ||
        current.pending
      )
        return state;
      next = {
        ...current,
        ...clearedTrial(current),
        slot: null,
        selectedTransition: "",
        objectiveSwapLimit: action.swapLimit,
        objectiveGroupId: action.groupId,
        selectionRevision: current.selectionRevision + 1,
        solutionId: action.solution.id,
        result: {
          ...current.result,
          solutions: [
            ...current.result.solutions.filter(
              (s) => s.id !== action.solution.id,
            ),
            action.solution,
          ],
        },
      };
      break;
    case "ui":
      next = {
        ...current,
        ...(action.patch.solutionId !== undefined
          ? {
              objectiveSwapLimit: undefined,
              objectiveGroupId: undefined,
              selectionRevision: current.selectionRevision + 1,
            }
          : {}),
        ...action.patch,
        ...((action.patch.solutionId !== undefined &&
          action.patch.solutionId !== current.solutionId) ||
        (action.patch.activeRole !== undefined &&
          action.patch.activeRole !== current.activeRole) ||
        (action.patch.slot !== undefined && action.patch.slot !== current.slot)
          ? clearedTrial(current)
          : {}),
      };
      break;
    case "trial":
      if (
        action.trial &&
        (current.pending ||
          current.outdated ||
          action.trial.resultFingerprint !== current.result?.fingerprint ||
          action.trial.source !== current.result?.source ||
          action.trial.solutionId !== current.solutionId ||
          action.trial.roleId !== current.activeRole)
      )
        return state;
      next = { ...current, ...clearedTrial(current), trial: action.trial };
      break;
    case "trial-start":
      if (
        !current.result ||
        current.outdated ||
        current.pending ||
        current.slot === null ||
        action.generation <= current.trialGeneration
      )
        return state;
      next = {
        ...current,
        trial: null,
        trialError: null,
        trialPending: true,
        trialGeneration: action.generation,
        trialRequest: {
          equipment: structuredClone(action.equipment),
          resultFingerprint: current.result.fingerprint,
          solutionId: current.solutionId,
          roleId: current.activeRole,
          slot: current.slot,
          revision: current.revision,
        },
      };
      break;
    case "trial-success": {
      const request = current.trialRequest;
      if (
        !current.trialPending ||
        current.trialGeneration !== action.generation ||
        !request ||
        current.outdated ||
        current.pending ||
        request.resultFingerprint !== current.result?.fingerprint ||
        request.solutionId !== current.solutionId ||
        request.roleId !== current.activeRole ||
        request.slot !== current.slot ||
        request.revision !== current.revision ||
        action.trial.resultFingerprint !== request.resultFingerprint ||
        action.trial.solutionId !== request.solutionId ||
        action.trial.roleId !== request.roleId ||
        Object.entries(request.equipment).some(
          ([slot, id]) => action.trial.equipment[slot as Slot] !== id,
        ) ||
        action.trial.source !== current.result?.source
      )
        return state;
      next = {
        ...current,
        trialPending: false,
        trialRequest: null,
        trial: structuredClone(action.trial),
      };
      break;
    }
    case "trial-error":
      if (
        !current.trialPending ||
        current.trialGeneration !== action.generation
      )
        return state;
      next = {
        ...current,
        trialPending: false,
        trialRequest: null,
        trialError: action.error,
      };
      break;
    case "trial-cancel":
      next = { ...current, ...clearedTrial(current) };
      break;
  }
  if (action.type === "edit" || action.type === "success")
    next = { ...next, ...resultStatus(next, state.context) };
  return { ...state, [action.mode]: next };
}
const version = 3;
export const storageKey = (player: string) =>
  `gear-drafts-v${version}:${player}`;
export function saveDrafts(state: State, storage: Storage) {
  if (!state.context) return;
  try {
    storage.setItem(
      storageKey(state.context.playerId),
      JSON.stringify({
        version,
        single: state.single.draft,
        multi: state.multi.draft,
        multiSeeded: state.multiSeeded,
      }),
    );
  } catch {
    /* Storage can be disabled; in-memory navigation still works. */
  }
}
export function readDrafts(
  player: string,
  storage: Storage,
): { single: Draft; multi: Draft; multiSeeded: boolean } | null {
  try {
    const data = JSON.parse(
      storage.getItem(storageKey(player)) ??
        storage.getItem(`gear-drafts-v2:${player}`) ??
        storage.getItem(`gear-drafts-v1:${player}`) ??
        "null",
    );
    if (![1, 2, version].includes(data?.version)) return null;
    const single = upgradeStoredDraft(data.single);
    const multi = upgradeStoredDraft(data.multi);
    if (!single || !multi) return null;
    if (data.version === 1) {
      const roles = multi.roles.map((role: import("../api/contracts").Role) =>
        role.combatTarget
          ? role
          : {
              ...role,
              combatTarget: structuredClone(
                multi.combatTarget ?? {
                  name: multi.target,
                  defence_level: Number(multi.defence) || 1,
                  magic_level: 1,
                  bonuses: {},
                },
              ),
              targetInputs: multi.combatTarget
                ? {}
                : { defence_level: multi.defence },
            },
      );
      return { ...data, single, multi: { ...multi, roles } };
    }
    return { ...data, single, multi };
  } catch {
    return null;
  }
}
/**
 * Checks a draft parsed from storage and fills in settings added since it was
 * written. Returns null when the value is not a usable draft.
 */
export function upgradeStoredDraft(value: unknown): Draft | null {
  if (!value || typeof value !== "object") return null;
  // Preserve the caller's top-level draft while applying stored-setting defaults.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const draft = { ...(value as any) };
  if (draft.fireTomePages === undefined) draft.fireTomePages = "burnt";
  if (draft.includeUntradeables === undefined)
    draft.includeUntradeables = false;
  if (draft.supportPolicy === undefined)
    draft.supportPolicy = "community_best_effort";
  if (draft.optimizationMode === undefined) draft.optimizationMode = "fast";
  if (draft.secondaryPriority === undefined)
    draft.secondaryPriority = "default";
  draft.secondaryPriority = migrateSecondaryPriority(draft.secondaryPriority);
  try {
    draft.objectives =
      draft.objectives === undefined
        ? legacyObjectives(draft.secondaryPriority)
        : canonicalObjectives(draft.objectives);
  } catch {
    return null;
  }
  const isValid = !(
    !["burnt", "searing"].includes(draft.fireTomePages) ||
    typeof draft.includeUntradeables !== "boolean" ||
    !secondaryPriorities.some(
      ([priority]) => priority === draft.secondaryPriority,
    ) ||
    !["fast", "thorough"].includes(draft.optimizationMode) ||
    !["verified_only", "community_best_effort"].includes(draft.supportPolicy) ||
    typeof draft.target !== "string" ||
    typeof draft.budget !== "string" ||
    (draft.wilderness !== undefined &&
      !isWildernessDeathSettings(draft.wilderness)) ||
    (draft.wildernessLimitLoss !== undefined &&
      typeof draft.wildernessLimitLoss !== "boolean") ||
    (draft.wildernessRiskBudget !== undefined &&
      typeof draft.wildernessRiskBudget !== "string") ||
    (draft.wildernessSpellCasts !== undefined &&
      typeof draft.wildernessSpellCasts !== "string") ||
    typeof draft.defence !== "string" ||
    !["owned", "usable", "future"].includes(draft.mode) ||
    !draft.assumptions ||
    typeof draft.assumptions.attack !== "string" ||
    typeof draft.assumptions.quest !== "boolean" ||
    typeof draft.assumptions.acquired !== "string" ||
    typeof draft.maxActions !== "string" ||
    typeof draft.supplies !== "string" ||
    !["base", "ordered", "explicit"].includes(draft.topology) ||
    !Array.isArray(draft.exclusions) ||
    !draft.exclusions.every((id: unknown) => Number.isSafeInteger(id)) ||
    !Array.isArray(draft.roles) ||
    draft.roles.length < 1 ||
    draft.roles.length > 4 ||
    !draft.roles.every(
      (r: {
        onSlayerTask?: unknown;
        safeSpotting?: unknown;
        minimumAttackRange?: unknown;
        fightDurationSeconds?: unknown;
        markOfDarkness?: unknown;
        id: unknown;
        name: unknown;
        style: string;
        weight: unknown;
        locks: unknown;
      }) =>
        typeof r.id === "string" &&
        typeof r.name === "string" &&
        (r.onSlayerTask === undefined || typeof r.onSlayerTask === "boolean") &&
        validMinimumRange(r.minimumAttackRange) &&
        (r.safeSpotting === undefined || typeof r.safeSpotting === "boolean") &&
        (r.fightDurationSeconds === undefined ||
          (typeof r.fightDurationSeconds === "string" &&
            !validationMessage(() =>
              integer(
                r.fightDurationSeconds as string,
                "Fight duration",
                1,
                3600,
              ),
            ))) &&
        (r.markOfDarkness === undefined ||
          typeof r.markOfDarkness === "boolean") &&
        ["melee", "ranged", "magic"].includes(r.style) &&
        typeof r.weight === "string" &&
        typeof r.locks === "object" &&
        r.locks !== null,
    )
  );
  const legacyWilderness =
    draft.wilderness &&
    draft.wildernessRiskBudget === undefined &&
    !(
      draft.wildernessLimitLoss === false &&
      Array.isArray(draft.objectives) &&
      fixedTrip(draft)
    );
  return isValid
    ? ({
        ...draft,
        wildernessLimitLoss: legacyWilderness
          ? true
          : (draft.wildernessLimitLoss ?? Boolean(draft.wilderness)),
        wildernessSpellCasts:
          draft.wildernessSpellCasts ?? String(DEFAULT_WILDERNESS_SPELL_CASTS),
        ...(legacyWilderness
          ? {
              budget: String(MAX_BUDGET_GP),
              wildernessRiskBudget: draft.budget,
            }
          : { wildernessRiskBudget: draft.wildernessRiskBudget ?? "0" }),
        roles: draft.roles.map((role: Draft["roles"][number]) => ({
          ...role,
          onSlayerTask: role.onSlayerTask ?? false,
          safeSpotting: role.safeSpotting ?? false,
          minimumAttackRange: role.minimumAttackRange ?? 2,
          fightDurationSeconds: role.fightDurationSeconds ?? "60",
          markOfDarkness: role.markOfDarkness ?? false,
        })),
      } as Draft)
    : null;
}
