"""Which steps a Landsat scene takes (docs/research/M25-landsat.md §3): its own `extract` and `warp`, no `stitch`, `locate` or `georef`.

`ForLandsat` puts a Landsat step in a declassified step's place under the same name, chosen by the job's dataset, so the job types, their
steps and the dispatcher stay as they are; `AlreadyGeoreferenced` skips a step a georeferenced product never needs.
"""

from collections.abc import Collection
from dataclasses import dataclass

from hcm_pipeline.contract import LANDSAT_DATASETS
from hcm_pipeline.jobs import JobContext, Skipped, StepResult
from hcm_pipeline.model import Job
from hcm_pipeline.runner import JobStep


def is_import_of(job: Job, datasets: Collection[str]) -> bool:
    """True for a `usgs-import` of a scene of one of `datasets`."""
    return job.type == "usgs-import" and job.params.get("dataset") in datasets


def is_landsat(job: Job) -> bool:
    """True for a `usgs-import` of a Landsat scene (its dataset says so)."""
    return is_import_of(job, LANDSAT_DATASETS)


@dataclass(frozen=True)
class AlreadyGeoreferenced:
    """A step a Landsat scene skips: its product is on the ground already."""

    name: str

    def run(self, ctx: JobContext) -> StepResult:
        return Skipped(f"a Landsat scene is already georeferenced: no {ctx.step or self.name}")


class ForDatasets:
    """`own` for the import of a scene of `datasets`, `other` for every other job, under `other`'s name."""

    def __init__(self, datasets: Collection[str], other: JobStep, own: JobStep) -> None:
        self._datasets = datasets
        self._other = other
        self._own = own

    @property
    def name(self) -> str:
        return self._other.name

    def run(self, ctx: JobContext) -> StepResult:
        return (self._own if is_import_of(ctx.job, self._datasets) else self._other).run(ctx)


class ForLandsat(ForDatasets):
    """`landsat` for a Landsat scene's job, `other` for every other job."""

    def __init__(self, other: JobStep, landsat: JobStep) -> None:
        super().__init__(LANDSAT_DATASETS, other, landsat)
