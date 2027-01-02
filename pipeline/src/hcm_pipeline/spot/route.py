"""Which steps a SPOT scene takes (docs/research/M32-spot.md §5): its own `fetch` and `extract`, then a declassified frame's."""

from hcm_pipeline.contract import SPOT_DATASETS
from hcm_pipeline.landsat.route import ForDatasets
from hcm_pipeline.runner import JobStep


class ForSpot(ForDatasets):
    """`spot` for a SPOT scene's job, `other` for every other job."""

    def __init__(self, other: JobStep, spot: JobStep) -> None:
        super().__init__(SPOT_DATASETS, other, spot)
