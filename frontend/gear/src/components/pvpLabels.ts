export const formatPvpNumber = (value: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: 3 });

const labels: Record<string, string> = {
  dps: "Regular DPS",
  freeze: "Freeze chance",
  ko: "KO chance",
  spec: "Special attack",
  spec_damage: "Expected spec damage",
  spec_max: "Spec maximum",
  prayer: "Prayer bonus",
  aggregate: "Aggregate score",
};

const sentence = (value: string) =>
  value
    .replaceAll("_", " ")
    .replace(/\bdps\b/g, "DPS")
    .replace(/^./, (c) => c.toUpperCase());

export function pvpLabel(key: string): string {
  if (key.startsWith("defence_roll:")) {
    const [, method, styles] = key.split(":");
    return (
      sentence(method) +
      " defence roll — " +
      styles.split("+").map(sentence).join(" / ")
    );
  }
  return labels[key] ?? sentence(key);
}
