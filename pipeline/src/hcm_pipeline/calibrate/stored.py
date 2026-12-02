"""`work/{city}/{job}/calibration.json`: a proof's tiles, kept for `georef` so a retry does not measure them again (M9 §5)."""

import json
from dataclasses import dataclass
from pathlib import Path
from typing import cast

import numpy

from hcm_pipeline.calibrate.dense import ROW_COLUMNS
from hcm_pipeline.calibrate.pieces import PieceMap, PiecewiseMap
from hcm_pipeline.calibrate.poly import Poly, PolyMap
from hcm_pipeline.geo import FloatArray


@dataclass(frozen=True)
class StoredPiece:
    """A proved piece of a strip (`calibrate/pieces.py`): its film columns, its polynomial and the film box its inverse is fitted over."""

    columns: tuple[int, int]
    forward: Poly
    box: tuple[float, float, float, float]

    def as_record(self) -> dict[str, object]:
        poly = self.forward
        return {
            "columns": list(self.columns),
            "order": poly.order,
            "centre": poly.centre.tolist(),
            "spread": poly.spread.tolist(),
            "coefficients": poly.coefficients.tolist(),
            "box": list(self.box),
        }

    @classmethod
    def of(cls, record: dict[str, object]) -> StoredPiece:
        columns = cast(list[int], record["columns"])
        poly = Poly(
            int(cast(int, record["order"])),
            numpy.array(record["centre"], numpy.float64),
            numpy.array(record["spread"], numpy.float64),
            numpy.array(record["coefficients"], numpy.float64),
        )
        box = cast(list[float], record["box"])
        return cls((int(columns[0]), int(columns[1])), poly, (box[0], box[1], box[2], box[3]))


def piecewise_of(pieces: tuple[StoredPiece, ...]) -> PiecewiseMap | None:
    """The strip's joined map from its stored pieces; None when there are none."""
    return PiecewiseMap(tuple(PieceMap(each.columns, PolyMap.over(each.forward, each.box)) for each in pieces)) if pieces else None


@dataclass(frozen=True)
class StoredTiles:
    """The tiles that counted, the proved order, the crop's corner in the film, the window's middle latitude, and a panoramic camera's
    radians a film column (M15 §2; None: no panoramic map, also in a file written before it existed)."""

    rows: FloatArray
    order: int
    left: int
    top: int
    middle_lat: float
    rad_per_px: float | None = None
    pieces: tuple[StoredPiece, ...] = ()

    def write(self, path: Path) -> Path:
        rows = numpy.round(self.rows, 3).tolist()
        record = {"rows": rows, "order": self.order, "left": self.left, "top": self.top, "middleLat": self.middle_lat}
        camera = {} if self.rad_per_px is None else {"radPerPx": self.rad_per_px}
        pieces = {"pieces": [each.as_record() for each in self.pieces]} if self.pieces else {}
        path.write_text(json.dumps({**record, **camera, **pieces}))
        return path

    @classmethod
    def read(cls, path: Path) -> StoredTiles:
        record = json.loads(path.read_text(encoding="utf-8"))
        rows = numpy.array(record["rows"], numpy.float64).reshape(-1, ROW_COLUMNS)
        camera = record.get("radPerPx")
        rad_per_px = float(camera) if isinstance(camera, int | float) else None
        pieces = tuple(StoredPiece.of(each) for each in record.get("pieces", []))
        return cls(rows, int(record["order"]), int(record["left"]), int(record["top"]), float(record["middleLat"]), rad_per_px, pieces)
