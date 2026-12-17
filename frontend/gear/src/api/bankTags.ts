import { slots, type Equipment, type Slot } from "./contracts";

// Official-client format: Wiki converter revision 15263469.
// Coordinates mirror EquipmentGrid in the first three bank columns.
const positions: Record<Slot, readonly [number, number]> = {
  head: [1, 0],
  cape: [0, 1],
  neck: [1, 1],
  ammo: [2, 1],
  weapon: [0, 2],
  body: [1, 2],
  shield: [2, 2],
  legs: [1, 3],
  hands: [0, 4],
  feet: [1, 4],
  ring: [2, 4],
};

// Leave one column between the equipment grid and the four-wide inventory.
const inventoryWidth = 4;
const inventoryStart = 4;

export function mobileBankTag(
  equipment: Equipment,
  switchSets: readonly Equipment[] = [],
): string | null {
  const worn = slots.map((slot) => equipment[slot]);
  const switches = switchSets.flatMap((set) => slots.map((slot) => set[slot]));
  if (
    [...worn, ...switches].some(
      (id) => id !== null && (!Number.isSafeInteger(id) || id <= 0),
    )
  )
    return null;
  const extras = [...new Set(switches)].filter(
    (id) => id !== null && !worn.includes(id),
  );
  const entries = [
    ...slots.flatMap((slot, i) => {
      const id = worn[i];
      return id === null || worn.indexOf(id) !== i
        ? []
        : [[id, ...positions[slot]]];
    }),
    ...extras.map((id, i) => [
      id,
      inventoryStart + (i % inventoryWidth),
      Math.floor(i / inventoryWidth),
    ]),
  ];
  return entries.length
    ? [1, entries.length, ...entries.flat()].join(",")
    : null;
}
