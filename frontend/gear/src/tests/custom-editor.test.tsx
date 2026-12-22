import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { optimizationRequest } from "../api/optimizationRequest";
import { RoleTargetEditor } from "../components/RoleTargetEditor";
import { TargetFields } from "../components/TargetFields";
import { newDraft, newRole, normalize } from "../state/scenario";

function Editor({ multi }: { multi: boolean }) {
  const [draft, setDraft] = useState(() => {
    const initial = newDraft();
    return multi
      ? { ...initial, roles: [...initial.roles, newRole(2)] }
      : initial;
  });
  return (
    <>
      {multi ? (
        <RoleTargetEditor
          draft={draft}
          role={draft.roles[0]}
          targets={[]}
          onChange={(patch) =>
            setDraft({
              ...draft,
              roles: [{ ...draft.roles[0], ...patch }, draft.roles[1]],
            })
          }
        />
      ) : (
        <TargetFields
          draft={draft}
          liveMode={false}
          targets={[]}
          errors={{}}
          change={(patch) => setDraft({ ...draft, ...patch })}
        />
      )}
      <output data-testid="editor-draft">{JSON.stringify(draft)}</output>
    </>
  );
}

const edit = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("submits identical advanced custom stats in Single and Multi", () => {
  const targets = [false, true].map((multi) => {
    const { unmount } = render(<Editor multi={multi} />);
    edit(multi ? "Role target defence" : "Target defence", "39");
    edit("Target Magic level", "23");
    edit("magic defence bonus", "-100");
    edit("ranged defence bonus", "56");
    edit("ranged light", "0");
    edit("ranged standard", "24");
    edit("ranged standard", "");
    edit("damage cap", "4");
    edit("damage cap", "");
    edit("Elemental weakness", "fire");
    edit("Weakness percent", "50");
    fireEvent.click(screen.getByLabelText("Undead target"));
    const draft = JSON.parse(screen.getByTestId("editor-draft").textContent!);
    const target = optimizationRequest(normalize(draft, "snapshot")).roles[0]
      .target;
    unmount();
    return target;
  });
  expect(targets[0]).toEqual(targets[1]);
  expect(targets[0]).toMatchObject({
    defence_level: 39,
    magic_level: 23,
    bonuses: { magic: -100, ranged: 56 },
    ranged_light: 0,
    weakness_percent: 50,
    weakness_element: "fire",
    traits: ["undead"],
  });
  expect(targets[0].ranged_standard ?? null).toBeNull();
  expect(targets[0].damage_cap ?? null).toBeNull();
});

it.each([false, true])(
  "clears disabled weakness and links distinct Magic errors (multi %s)",
  (multi) => {
    render(<Editor multi={multi} />);
    edit("Elemental weakness", "fire");
    edit("Weakness percent", "50");
    edit("Elemental weakness", "");
    expect(screen.getByLabelText("Weakness percent")).toHaveValue(0);
    edit("Target Magic level", "-1");
    edit("magic defence bonus", "-101");
    const level = screen.getByLabelText("Target Magic level");
    const bonus = screen.getByLabelText("magic defence bonus");
    expect(level).toHaveAccessibleDescription(/magic level/i);
    expect(bonus).toHaveAccessibleDescription(/magic defence bonus/i);
  },
);

it("keeps incomplete Single defence edits through name and trait changes", () => {
  render(<Editor multi={false} />);
  edit("Target defence", "");
  edit("Custom target", "My target");
  fireEvent.click(screen.getByLabelText("Undead target"));
  const draft = () =>
    JSON.parse(screen.getByTestId("editor-draft").textContent!);
  expect(draft()).toMatchObject({
    target: "My target",
    defence: "",
    targetInputs: { defence_level: "" },
  });
  expect(() => normalize(draft(), "snapshot")).toThrow(/defence/i);
  edit("Target defence", "0");
  expect(draft()).toMatchObject({
    defence: "0",
    combatTarget: { name: "My target", defence_level: 0, traits: ["undead"] },
  });
});
