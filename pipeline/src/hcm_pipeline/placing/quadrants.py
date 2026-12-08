"""A map scanned as four quadrant folders (docs/research/M20-import-local.md §19.1): `1_quadrat` ... `4_quadrat`, `Quadrant I` ... `IV`.

Each folder is one quarter of the map, numbered as a plane's quadrants are (`archive.grammar.quadrant_of`): I north-east, II north-west,
III south-west, IV south-east, so the four folders are a 2 x 2 super-grid of blocks (`grammar.QUADRANT_BLOCKS`). A folder's sheets fill
its block in their natural order, `rows` x `cols` of them (the columns from the sheets' count and shape, `sheetnames.col_candidates`).
By default a block counts outward from the map's centre: its columns from the middle meridian (a western block is read right to left)
and its rows from the middle parallel (a northern block is read bottom up). Scanners do not always keep that order, so each block's row
order and column direction are options (`options`) the seams choose between (`best_cells`, called by `autostitch`): the default
first, kept on a tie. Nothing here is tied to one city.
"""

import itertools
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Final

from hcm_pipeline.archive import grammar

Cell = tuple[int, int]
# A block's rows are permuted only up to this many rows (4! = 24 options); a taller block keeps its default and its reverse.
PERMUTED_ROWS: Final = 4
PASSES: Final = 2
# Fewer quadrant folders than this are no super-grid (one folder is a plain folder of sheets).
MIN_QUADRANTS: Final = 2


@dataclass(frozen=True)
class Block:
    """One quadrant folder: its sheets in natural order, its top left cell, its rows and columns, and which way it counts by default."""

    members: tuple[int, ...]
    origin: Cell
    rows: int
    cols: int
    north: bool
    west: bool

    def cells(self, row_order: Sequence[int], flip: bool) -> dict[int, Cell]:
        """The block's sheets on their cells: the `n`-th row of sheets on the block's row `row_order[n]`, columns mirrored on `flip`."""
        columns = _directed(self.cols, flip)
        places = [divmod(position, self.cols) for position in range(len(self.members))]
        return {
            index: (self.origin[0] + row_order[row], self.origin[1] + columns[col])
            for index, (row, col) in zip(self.members, places, strict=True)
        }

    def options(self) -> list[dict[int, Cell]]:
        """Every row order and column direction to try, the default (outward from the centre) first."""
        return [self.cells(order, flip) for order in _orders(self.rows, self.north) for flip in (self.west, not self.west)]


def _directed(cols: int, flip: bool) -> list[int]:
    return list(reversed(range(cols))) if flip else list(range(cols))


def _orders(rows: int, north: bool) -> list[tuple[int, ...]]:
    """The row orders to try, the default outward from the middle parallel first."""
    default = _outward(rows, north)
    return [default, *[order for order in _row_orders(rows) if order != default]]


def _outward(rows: int, north: bool) -> tuple[int, ...]:
    """A block's rows counted from the middle parallel: bottom up in a northern block, top down in a southern one."""
    return tuple(reversed(range(rows))) if north else tuple(range(rows))


def _row_orders(rows: int) -> list[tuple[int, ...]]:
    if rows <= PERMUTED_ROWS:
        return list(itertools.permutations(range(rows)))
    return [tuple(range(rows)), tuple(reversed(range(rows)))]


def folders_of(parents: Sequence[str]) -> dict[int, int] | None:
    """Each folder's quadrant (folder index to 1-4) when every folder names a different quadrant and there are at least two; else None."""
    found = [grammar.quadrant_of(parent.rsplit("/", 1)[-1]) for parent in parents]
    known = [quadrant for quadrant in found if quadrant is not None]
    return dict(enumerate(known)) if _distinct(known, len(found)) else None


def _distinct(known: Sequence[int], folders: int) -> bool:
    """Every folder named a quadrant, no two the same one, and at least `MIN_QUADRANTS` of them."""
    return len(known) == folders >= MIN_QUADRANTS and len(set(known)) == folders


def blocks_of(members: Mapping[int, Sequence[int]], cols: int) -> list[Block]:
    """The quadrants' blocks (`members`: quadrant to its sheets in natural order) on `cols` columns each, as many rows as the fullest
    needs, laid on the 2 x 2 super-grid."""
    rows = max(-(-len(sheets) // cols) for sheets in members.values())
    found = []
    for quadrant, sheets in sorted(members.items()):
        block_row, block_col = grammar.QUADRANT_BLOCKS[quadrant]
        found.append(Block(tuple(sheets), (block_row * rows, block_col * cols), rows, cols, block_row == 0, block_col == 0))
    return found


def default_cells(blocks: Sequence[Block]) -> dict[int, Cell]:
    """Every sheet on its block's default cell."""
    found: dict[int, Cell] = {}
    for block in blocks:
        found.update(block.options()[0])
    return found


def best_cells(blocks: Sequence[Block], support: Callable[[Mapping[int, Cell], frozenset[int]], float]) -> dict[int, Cell]:
    """Each block on the option whose seams join best: `support(cells, members)` of the seams that touch the block's own sheets, its
    neighbouring blocks where they are at the time (a block whose own rows hardly join is placed by the rows it meets across the
    quarter's edge); `PASSES` rounds, so a block chosen early is checked again against its neighbours' choices. The default on a tie."""
    found = default_cells(blocks)
    for _ in range(PASSES):
        for block in blocks:
            members = frozenset(block.members)
            options = block.options()
            scores = [support({**found, **option}, members) for option in options]
            found.update(options[scores.index(max(scores))])
    return found
