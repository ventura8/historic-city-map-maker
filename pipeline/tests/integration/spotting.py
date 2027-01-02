"""The documents of a SPOT import (M32), shared by its tests."""

from hcm_pipeline.model import Timestamp

from tests.fakes.world import CITY, JOB_ID, LAYER_ID, NOW, OWNER_UID, PipelineWorld, stamp_of
from tests.synthetic.spot import DATASET, SCENE_ID


def seed_spot(world: PipelineWorld) -> None:
    """A `usgs-import` of a SPOT scene and its version, as `imagery.import` and the dispatcher leave them."""
    world.seed_city()
    source = {"entityId": SCENE_ID, "dataset": DATASET, "sensor": "SPOT2"}
    world.seed_job(JOB_ID, "usgs-import", source)
    corners = [world.scene.corners[key] for key in ("nw", "ne", "se", "sw")]
    scene = {**source, "resolutionM": 10, "coverage": 1, "acquisitionDate": "1991-07-14", "footprint": corners, "layerId": LAYER_ID}
    world.store.seed(f"cities/{CITY}/usgsScenes/{SCENE_ID}", scene)
    version = {
        "layerId": LAYER_ID,
        "jobId": JOB_ID,
        "origin": "usgs",
        "state": "processing",
        "source": {"kind": "usgs", **source, "acquisitionDate": "1991-07-14"},
        "label": {"ro": "SPOT 2, 14 iulie 1991", "en": "SPOT 2, 14 July 1991"},
        "year": 1991,
        "date": "1991-07-14",
        "sensor": "SPOT2",
        "createdBy": OWNER_UID,
        "createdAt": Timestamp.at(NOW - 100),
        **stamp_of(NOW - 100),
    }
    world.store.seed(world.version_path(), version)
