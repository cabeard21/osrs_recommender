import { useGear } from "../state/GearProvider";
import { Timestamp } from "./Timestamp";

export function LiveAccountContext() {
  const { state, loadContext } = useGear();
  const live = state.context?.live;
  if (!live) return null;
  return (
    <section className="panel account-context">
      <h2>
        {live.account?.last_sync_at ? "Account" : "No synchronized account"}
      </h2>
      {!live.account?.last_sync_at && (
        <p>
          Sync with RuneLite, then refresh. Until then nothing can be confirmed
          as owned or wearable. <a href="/settings">Open Settings</a>
        </p>
      )}
      <p>
        {live.account?.username ?? "No account"} · Last synchronization:{" "}
        {live.account?.last_sync_at ? (
          <Timestamp value={live.account.last_sync_at} />
        ) : (
          "Never"
        )}
      </p>
      <button type="button" onClick={() => void loadContext()}>
        Refresh account
      </button>
      {live.data_source && (
        <p>
          Data source: {live.data_source.label} · Last retrieved:{" "}
          <Timestamp value={live.data_source.fetched_at} />
        </p>
      )}
      <details>
        <summary>Detailed account observations</summary>
        <p>
          Observations describe the last accepted sync; they are not a live
          connection.
        </p>
        {live.account && (
          <p>
            {Object.entries(live.account.skills)
              .map(([key, skill]) => `${key}: ${skill.level}`)
              .join(" · ") || "No skill observations"}
          </p>
        )}
        {Object.entries(live.container_scans).map(([container, scan]) => (
          <p key={container}>
            {container}:{" "}
            {scan
              ? `${scan.note ?? "Last observed"} ${scan.scanned_at} (${scan.source})`
              : "No scan — unknown"}
          </p>
        ))}
        <p>
          Older observations may be stale. Sync again to confirm current
          equipment and ownership.
        </p>
        <p>Snapshot: {live.account?.snapshot_id ?? "Unavailable"}</p>
      </details>
    </section>
  );
}
