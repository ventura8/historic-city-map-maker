"""The merge's bounded composite (docs/research/M8-join-interfaces.md §3, `merge` 3 and 4; LESSONS 2026-11-30).

The merge once warped every part onto the whole window and kept them all until the composite: a 1990 join asked for 421 GB of
84 GB free. Now each part is warped twice, one at a time, and deleted at once. The first pass keeps only its small levels (its
tones and where it covers); the second cuts the part into the mosaic's blocks it is read for (a weight there, or a cover that
may fill a hole) and drops it. A block is composited, by the unchanged `compose_block` with every part in its own order, as
soon as its last part is cut, and its pieces are deleted: the seams and feathers are the same pixels as before. The parts are
taken in the order their tops come down the window, so only a band of blocks waits for its parts at any time.
"""

import dataclasses
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass
from pathlib import Path

import numpy
import numpy.typing

from hcm_pipeline.geo import Grid
from hcm_pipeline.images import UInt8Array
from hcm_pipeline.join.canvas import DatasetSource, Patch, PixelBox, Raster
from hcm_pipeline.join.compose import (
    BLOCK_PX,
    COLOUR_BLOCK_PX,
    Layer,
    Levels,
    blocks,
    compose_block,
    covers_block,
    created,
    weight_touches,
    write_block,
)
from hcm_pipeline.join.film_rim import keep_of
from hcm_pipeline.raster import gdal
from hcm_pipeline.rasters import GTIFF_OPTIONS

Warp = Callable[[int], AbstractContextManager[Path]]


@dataclass(frozen=True)
class Small:
    """What the first pass keeps of a part: its tone level, where it covers on the owner level, and whether it is in colour."""

    tone: Raster
    covers: numpy.typing.NDArray[numpy.bool_]
    colour: bool
    keep: numpy.typing.NDArray[numpy.float32] | None = None


def measured(file: Path, tone_grid: Grid, owner_grid: Grid, cell_m: float, *, mosaic: bool = False) -> Small:
    """A warped part's small levels, read the way the whole-file merge read them, and its film rim (`join/film_rim.py`); the part
    is released by the caller. The rim is no cover: a cell only the rim covered is no data."""
    source = DatasetSource(file)
    try:
        owner = source.averaged(owner_grid)
        if mosaic:
            return Small(source.averaged(tone_grid), owner.alpha > 0, source.colour, None)
        keep = keep_of(owner.grey, owner.alpha, cell_m)
        return Small(source.averaged(tone_grid), (owner.alpha > 0) & (keep > 0), source.colour, keep)
    finally:
        source.close()


class Piece(DatasetSource):
    """A part's pixels over one block, cut from its warped file: read in the mosaic's pixels, as the whole file was."""

    def __init__(self, path: Path, box: PixelBox) -> None:
        super().__init__(path)
        self._box = box

    def read(self, box: PixelBox) -> Patch:
        return super().read(box.moved(-self._box.x0, -self._box.y0))

    def read_colour(self, box: PixelBox) -> Patch:
        return super().read_colour(box.moved(-self._box.x0, -self._box.y0))


class Unread:
    """A part a block never reads (`compose_block` asks only those with a weight or a cover there)."""

    def read(self, box: PixelBox) -> Patch:
        width, height = box.size
        empty: UInt8Array = numpy.zeros((height, width), numpy.uint8)
        return Patch(empty, empty)


def read_by(layer: Layer, box: PixelBox, levels: Levels) -> bool:
    """`compose_block` reads the part in this block: it has a weight here, or a cover that may fill a hole."""
    return weight_touches(layer, box, levels.owner_ratio) or covers_block(layer, box, levels.owner_ratio)


def sweep(covers: Sequence[numpy.typing.NDArray[numpy.bool_]]) -> list[int]:
    """The parts in the order their tops come down the window (a part covering nothing last)."""
    tops = [int(numpy.argmax(rows)) if rows.any() else len(rows) for rows in (cover.any(axis=1) for cover in covers)]
    return sorted(range(len(covers)), key=lambda index: (tops[index], index))


def readers(layers: Sequence[Layer], every: Sequence[PixelBox], levels: Levels) -> list[frozenset[int]]:
    """Each block's parts."""
    return [frozenset(index for index, layer in enumerate(layers) if read_by(layer, box, levels)) for box in every]


def _area(box: PixelBox) -> int:
    width, height = box.size
    return width * height


def cut_by(needs: Sequence[frozenset[int]], part: int) -> list[int]:
    """The blocks that read `part`."""
    return [block for block, need in enumerate(needs) if part in need]


def last_cut(waiting: list[set[int]], block: int, part: int) -> bool:
    """`part` cut for `block`: whether it was the last the block waited for."""
    waiting[block].discard(part)
    return not waiting[block]


def _released(needs: Sequence[frozenset[int]], every: Sequence[PixelBox], waiting: list[set[int]], cut: Sequence[int], part: int) -> int:
    """The pixels of the pieces of every block `part` was the last of: composited, they are deleted."""
    return sum(_area(every[block]) * len(needs[block]) for block in cut if last_cut(waiting, block, part))


def piece_peak(needs: Sequence[frozenset[int]], every: Sequence[PixelBox], order: Sequence[int]) -> int:
    """The most pixels of pieces held at once (before compression), cut in `order`: what the second pass needs beyond a part and the
    mosaic (`join/room.needed_to_merge`)."""
    waiting = [set(need) for need in needs]
    held, peak = 0, 0
    for part in order:
        cut = cut_by(needs, part)
        held += sum(_area(every[block]) for block in cut)
        peak = max(peak, held)
        held -= _released(needs, every, waiting, cut, part)
    return peak


@dataclass
class Streamed:
    """The second pass: the mosaic's file, its blocks, the parts each one reads and the pieces cut so far."""

    target: Path
    grid: Grid
    layers: Sequence[Layer]
    levels: Levels
    colour: bool
    piece_file: Callable[[int, int], Path]

    def __post_init__(self) -> None:
        self.every = blocks(self.grid.width, self.grid.height, COLOUR_BLOCK_PX if self.colour else BLOCK_PX)
        self.needs = readers(self.layers, self.every, self.levels)
        self.waiting = [set(need) for need in self.needs]
        self.done = 0

    def run(self, order: Sequence[int], warp: Warp, tick: Callable[[float], None]) -> Path:
        dataset = created(self.target, self.grid, self.colour)
        try:
            # Empty blocks already read as transparent in the sparse output.
            self.done = self.needs.count(frozenset())
            if self.done:
                tick(self.done / len(self.every))
            for part in order:
                with warp(part) as file:
                    self._cut(dataset, part, file, tick)
        finally:
            dataset.Close()
        return self.target

    def _cut(self, dataset: gdal.Dataset, part: int, file: Path, tick: Callable[[float], None]) -> None:
        """The part's pieces cut and the part deleted; every block it was the last of is composited."""
        cut = cut_by(self.needs, part)
        self._pieces(part, file, cut)
        for block in cut:
            if last_cut(self.waiting, block, part):
                self._finish(dataset, block, tick)

    def _pieces(self, part: int, file: Path, cut: Sequence[int]) -> None:
        for block in cut:
            box = self.every[block]
            window = [box.x0, box.y0, *box.size]
            options = [*GTIFF_OPTIONS, "SPARSE_OK=YES"]
            gdal.Translate(str(self.piece_file(block, part)), str(file), srcWin=window, creationOptions=options).Close()

    def _finish(self, dataset: gdal.Dataset, block: int, tick: Callable[[float], None]) -> None:
        box = self.every[block]
        pieces = {part: Piece(self.piece_file(block, part), box) for part in self.needs[block]}
        layers = [dataclasses.replace(layer, source=pieces.get(index, Unread())) for index, layer in enumerate(self.layers)]
        bands, alpha = compose_block(layers, box, self.levels, self.colour)
        write_block(dataset, bands, alpha, box)
        dataset.FlushCache()
        for part, piece in pieces.items():
            piece.close()
            self.piece_file(block, part).unlink(missing_ok=True)
        self.done += 1
        tick(self.done / len(self.every))
