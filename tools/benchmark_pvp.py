"""Repeatable catalog-backed PvP smoke benchmark on a synthetic account."""

import json
import time
from datetime import UTC, datetime
from types import SimpleNamespace

from tools.benchmark_gear_search_quality import _rss
from tracker.accounts.snapshot import AccountSnapshot
from tracker.content.loader import load_content
from tracker.domain.types import QuestStatus, SkillState, Source
from tracker.gear.catalog import load_catalog
from tracker.gear.native import execution
from tracker.gear.pvp_joint import PvpRequest, optimize_pvp
from tracker.gear.pvp_targets import presets


def fixture():
    content = load_content()
    catalog = load_catalog(content)
    gear = SimpleNamespace(content=content, equipment_catalog=lambda: catalog)
    snapshot = AccountSnapshot(
        1,
        "benchmark",
        skills={
            s: SkillState(99, None, Source.MANUAL, datetime(2026, 1, 1, tzinfo=UTC))
            for s in ("attack", "strength", "defence", "ranged", "magic", "prayer", "hitpoints")
        },
        quests={"desert_treasure_i": QuestStatus.COMPLETE, "lost_city": QuestStatus.COMPLETE},
    )
    req = PvpRequest(
        expected_snapshot_id=snapshot.fingerprint,
        targets=presets(),
        assumed_item_ids=[
            11802,
            27690,
            1215,
            4153,
            861,
            892,
            11775,
            2503,
            1127,
            1079,
            4675,
            2412,
            6737,
            6585,
            1712,
            1163,
            4087,
            4091,
            4093,
            12848,
            24225,
        ],
        roles={r: {} for r in ("tank", "melee", "ranged", "magic", "spec")},
        objectives={"dps": 30, "freeze": 20, "ko": 20, "defence_roll:minimum:ranged+magic": 30},
    )
    return gear, snapshot, req


def main():
    gear, snapshot, req = fixture()
    for count in (3, 5, 8):
        start = time.perf_counter()
        with execution(True, required=True):
            result = optimize_pvp(
                req.model_copy(update={"targets": req.targets[:count]}),
                snapshot,
                gear,
                {},
                lambda: False,
            )
        print(
            count,
            time.perf_counter() - start,
            result["diagnostics"],
            [len(f["points"]) for f in result["frontiers"]],
            result["references"],
            len(json.dumps(result)),
            {"working_set_and_process_peak_bytes": _rss()},
            flush=True,
        )


if __name__ == "__main__":
    main()
