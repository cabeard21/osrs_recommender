import { CustomTargetFields } from "./CustomTargetFields";
import { TargetHitpointsFields } from "./TargetHitpointsFields";
import { NpcTargetPicker } from "./NpcTargetPicker";
import type { CombatTarget, Draft, Role } from "../api/contracts";
/** The target a configuration uses, falling back to the draft-level target. */
export function effectiveRoleTarget(role: Role, draft: Draft): CombatTarget {
  return (
    role.combatTarget ??
    draft.combatTarget ?? {
      name: draft.target,
      defence_level: Number(draft.defence),
      magic_level: 1,
      bonuses: {},
    }
  );
}

export function RoleTargetEditor({
  role,
  draft,
  targets,
  onChange,
  onApplyToAll,
  isSharedByAll = false,
}: {
  role: Role;
  draft: Draft;
  targets: CombatTarget[];
  onChange: (patch: Partial<Role>) => void;
  onApplyToAll?: () => void;
  isSharedByAll?: boolean;
}) {
  const target = effectiveRoleTarget(role, draft);
  return (
    <div className="raised">
      <NpcTargetPicker
        selection={role.targetSelection}
        inputs={role.targetInputs}
        target={target}
        validationName={role.name}
        onChange={onChange}
      />
      <TargetHitpointsFields
        target={target}
        inputs={role.targetInputs}
        fixedBase={!!role.targetSelection}
        onChange={onChange}
      />
      {onApplyToAll && (
        <button
          type="button"
          disabled={isSharedByAll}
          title={
            isSharedByAll
              ? "Every configuration already uses this target"
              : undefined
          }
          onClick={onApplyToAll}
        >
          Use this target for all configurations
        </button>
      )}
      {!role.targetSelection && (
        <details className="control-help">
          <summary>Use custom target stats</summary>
          <CustomTargetFields
            target={target}
            inputs={role.targetInputs}
            targets={targets}
            roleName={role.name}
            onChange={onChange}
          />
        </details>
      )}
    </div>
  );
}
