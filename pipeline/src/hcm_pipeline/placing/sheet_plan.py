"""M20 §23 (docs/research/M20-import-local.md): what a composite's warp knows of its sheets. A sheet is a part of the canvas's parts
record, by its index; it may have its own pairs (scan pixels to EPSG:3857 metres, rendered as a thin-plate spline or a polynomial of
its own transform's order) or be left out. A part neither names is warped through the whole canvas's pairs, as before."""

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Final

from hcm_pipeline.placing.raster_io import Pair

# A sheet's transform as GDAL renders it: a spline, else the polynomial order (`GEOREF_TRANSFORMS`).
ORDERS: Final = {"affine": 1, "similarity": 1, "poly2": 2, "poly3": 3}


@dataclass(frozen=True)
class SheetFit:
    """A sheet's own pairs and its transform."""

    pairs: tuple[Pair, ...]
    transform: str

    @property
    def tps(self) -> bool:
        return self.transform == "tps"

    @property
    def order(self) -> int:
        return ORDERS.get(self.transform, 1)


@dataclass(frozen=True)
class SheetPlans:
    """The sheets fitted on their own, by part index, and the parts left out."""

    own: Mapping[int, SheetFit] = field(default_factory=dict)
    excluded: frozenset[int] = frozenset()

    def keeps(self, index: int) -> bool:
        return index not in self.excluded
