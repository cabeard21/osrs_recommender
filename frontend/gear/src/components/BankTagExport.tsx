import { useEffect, useState } from "react";
import type { Equipment } from "../api/contracts";
import { mobileBankTag } from "../api/bankTags";
import { Dialog } from "./Dialog";

type BankTagProps = {
  name: string;
  equipment: Equipment;
  switchSets?: readonly Equipment[];
};
type Tag = { name: string; code: string | null; combined: boolean };
const unavailable =
  "Bank tag export requires nonempty equipment with valid item IDs.";

export function BankTagExport({ name, equipment, switchSets }: BankTagProps) {
  const code = mobileBankTag(equipment, switchSets);
  return (
    <ExportSession
      key={`${name}:${code}`}
      name={name}
      code={code}
      combined={switchSets !== undefined}
    />
  );
}

function ExportSession({ name, code, combined }: Tag) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    // History navigation can hide the workspace without unmounting its results.
    const close = () => setOpen(false);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, [open]);
  return (
    <div>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={!code}
        onClick={() => setOpen(true)}
      >
        Export mobile bank tag
      </button>
      {!code && <p>{unavailable}</p>}
      {open && code && (
        <Dialog title="Export mobile bank tag" onClose={() => setOpen(false)}>
          <TagCode name={name} code={code} combined={combined} />
        </Dialog>
      )}
    </div>
  );
}

function TagCode({ code, name, combined }: Tag & { code: string }) {
  const count = code.split(",")[1];
  const [status, setStatus] = useState<"copied" | "error" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  }
  return (
    <>
      <p>
        {name} · {count} {combined ? "unique" : "equipped"}{" "}
        {count === "1" ? "item" : "items"}
      </p>
      <p>
        {combined
          ? "Tank gear is on the left and switches are on the right. Shared items appear once."
          : "Items follow the equipment layout, including gaps for empty slots."}
      </p>
      <p>
        In OSRS mobile, open the Bank Tags menu, choose Import, and paste this
        code. Name the tag in-game.
      </p>
      <label>
        Bank tag code
        <textarea readOnly rows={4} value={code} spellCheck={false} />
      </label>
      <button onClick={() => void copy()}>Copy code</button>
      {status === "copied" && <p role="status">Bank tag code copied.</p>}
      {status === "error" && (
        <p role="alert">Could not copy. Select and copy the code above.</p>
      )}
    </>
  );
}
