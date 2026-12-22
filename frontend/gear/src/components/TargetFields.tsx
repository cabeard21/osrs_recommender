import { CustomTargetFields } from "./CustomTargetFields";
import { TargetHitpointsFields } from "./TargetHitpointsFields";
import type { ReactNode } from "react";
import type { CombatTarget, Draft } from "../api/contracts";
import type { DraftFieldErrors } from "../state/scenario";
import { NpcTargetPicker } from "./NpcTargetPicker";

function CustomTargetWrapper({
  isCollapsible,
  children,
}: {
  isCollapsible: boolean;
  children: ReactNode;
}) {
  if (!isCollapsible) return <>{children}</>;
  return (
    <details className="control-help">
      <summary>Use custom target stats</summary>
      {children}
    </details>
  );
}

export function TargetFields({
  draft,
  liveMode,
  targets,
  change,
}: {
  draft: Draft;
  liveMode: boolean;
  targets: CombatTarget[];
  errors: DraftFieldErrors;
  change: (patch: Partial<Draft>) => void;
}) {
  const target = draft.combatTarget ?? {
    name: draft.target,
    defence_level: Number(draft.defence),
    magic_level: 1,
    bonuses: {},
  };
  return (
    <div>
      {liveMode && (
        <NpcTargetPicker
          selection={draft.targetSelection}
          inputs={draft.targetInputs}
          target={draft.combatTarget}
          validationName="Encounter"
          onChange={(patch) =>
            change({
              ...patch,
              target: patch.combatTarget?.name ?? draft.target,
              defence: String(
                patch.combatTarget?.defence_level ?? draft.defence,
              ),
            })
          }
        />
      )}
      {liveMode && !draft.targetSelection && (
        <p className="target-hint">
          No NPC selected · using “{draft.target}”, defence {draft.defence}.
          Search above for a real target.
        </p>
      )}
      <TargetHitpointsFields
        target={target}
        inputs={draft.targetInputs}
        fixedBase={!!draft.targetSelection}
        onChange={change}
      />
      {!draft.targetSelection && (
        <CustomTargetWrapper isCollapsible={liveMode}>
          <CustomTargetFields
            target={target}
            inputs={
              draft.defence.trim()
                ? draft.targetInputs
                : { ...draft.targetInputs, defence_level: draft.defence }
            }
            targets={targets}
            showPresets={liveMode}
            onChange={(patch) =>
              change({
                ...patch,
                target: patch.combatTarget.name,
                defence:
                  (patch.targetInputs ?? draft.targetInputs)?.defence_level ??
                  String(patch.combatTarget.defence_level),
              })
            }
          />
        </CustomTargetWrapper>
      )}
    </div>
  );
}
