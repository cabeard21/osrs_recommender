"""Same-origin browser access to the dedicated tank-based PvP search."""

import asyncio
from threading import Event
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request

from tracker.api.gear_optimizations import _await_publication, error, same_origin
from tracker.api.gear_ui import GearRoute, no_cache, resources
from tracker.gear.native import NativeSearchUnavailable, NativeSearchUnsupported, execution
from tracker.gear.progress import StageReporter
from tracker.gear.progress_tracker import RunProgress
from tracker.gear.pvp_joint import MODEL_VERSION, PvpRequest, optimize_pvp
from tracker.gear.pvp_targets import presets

router = APIRouter(
    prefix="/ui-api/gear",
    tags=["Gear browser"],
    dependencies=[Depends(no_cache)],
    route_class=GearRoute,
)


@router.get("/pvp")
def catalog(request: Request) -> dict[str, Any]:
    items = request.app.state.gear_service.equipment_catalog().items
    return {
        "presets": presets(),
        "names": {key: item.name for key, item in items.items()},
        "model_version": MODEL_VERSION,
    }


def _search(
    body: PvpRequest, snapshot: Any, gear: Any, prices: Any, stopped: Event, identity: UUID | None
) -> dict[str, Any]:
    if not gear._optimization_lock.acquire(blocking=False):
        raise error("optimizer_busy", "Another equipment search is running; retry shortly", 503)
    tracker = None
    succeeded = False
    try:
        if identity:
            tracker = RunProgress(
                has_frontiers=True,
                timing_key=(
                    MODEL_VERSION,
                    body.optimization_mode,
                    len(body.roles),
                    len(body.targets),
                    tuple(body.objectives),
                ),
                model=gear._timings,
            )
            gear._progress_record = (str(identity), tracker)
        with execution(gear.native_search, required=gear.native_required):
            result = optimize_pvp(
                body,
                snapshot,
                gear,
                prices,
                stopped.is_set,
                StageReporter(tracker.handle if tracker else None),
            )
            succeeded = True
            return result
    finally:
        gear._optimization_lock.release()
        if tracker:
            tracker.finish(succeeded=succeeded)


@router.post("/pvp")
async def optimize(
    request: Request, body: PvpRequest, x_pvp_progress: Annotated[UUID | None, Header()] = None
) -> dict[str, Any]:
    same_origin(request)
    snapshot, gear, prices = await asyncio.to_thread(resources, request)
    if snapshot is None:
        raise error("account_unavailable", "Synchronize an account before optimizing", 409)
    if snapshot.fingerprint != body.expected_snapshot_id:
        raise error(
            "snapshot_changed",
            "Account observations changed; refresh and rerun",
            409,
            "expected_snapshot_id",
            phase="admission",
        )
    stopped = Event()
    worker = asyncio.create_task(
        asyncio.to_thread(_search, body, snapshot, gear, prices, stopped, x_pvp_progress)
    )
    try:
        return await _await_publication(request, stopped, worker)
    except NativeSearchUnsupported as exc:
        raise error("native_search_unsupported", str(exc)) from exc
    except NativeSearchUnavailable as exc:
        raise error(
            "native_search_unavailable",
            "Rebuild the native release and restart Gear.",
            503,
        ) from exc
    except ValueError as exc:
        if str(exc).startswith("optimization_cancelled"):
            raise error("optimization_cancelled", "Optimization cancelled", 499) from exc
        raise error("invalid_request", str(exc)) from exc
