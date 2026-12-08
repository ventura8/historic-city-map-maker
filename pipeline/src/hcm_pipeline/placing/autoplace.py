"""An automatic layout mosaicked and placed, or kept for its owner (docs/research/M20-import-local.md §19.6, §19.7).

`mosaicked` writes the canvas window by window (`canvas_window`) and places it as one map; when that map waits for points, its picture
is kept as the stitched one with the layout's files. An automatic layout of a framed series with sheets whose neat line was not found
(`no-frame`, `framing`) waits in Help calibrate (`frame-not-found`) with them named; the owner's layout goes on without them, named in
the log and in `leftOut` (lessons of 2026-11-24).
`wait_layout` does not mosaic: it renders a preview of the proposal (at most
`PREVIEW_PX`, the georeferencer's scan) and the version waits with `layout-check` for its owner to check the layout in the tile wizard.
"""

from collections.abc import Sequence
from pathlib import Path, PurePosixPath
from typing import Final

from hcm_pipeline.jobs import JobContext, StepResult, Waiting
from hcm_pipeline.placing import fullres, fullres_parts
from hcm_pipeline.placing.autostitch import CANVAS_MAX_PX, NO_FRAME, NO_NAME, Proposal, propose
from hcm_pipeline.placing.canvas_window import Canvas, render
from hcm_pipeline.placing.layout_files import publish_layout, revision_of
from hcm_pipeline.placing.raster_io import read_working
from hcm_pipeline.placing.series import SeriesJob, Sheet
from hcm_pipeline.placing.single import drawn_of, place_map
from hcm_pipeline.placing.stitched import PREVIEW_PX, Stitched, publish_stitched, wait_stitched

CANVAS: Final = "canvas.tif"
PREVIEW: Final = "layout-preview.tif"
LAYOUT_CHECK: Final = "layout-check"
FRAME_NOT_FOUND: Final = "frame-not-found"
OWNER: Final = "owner"
UNFRAMED_DROPPED: Final = (
    "{count} of {total} sheets have no neat line found or no place in their name: the owner's layout is placed without them ({names})"
)
# Sheets a person places by hand (2026-12-08): no neat line found, or a name that gives no cell among named ones.
BY_HAND: Final = (NO_FRAME, NO_NAME)
NAMES_LOGGED: Final = 30
NOTE_BY_HAND: Final = (
    "{count} of {total} sheets could not be placed by themselves: open Help calibrate, put each in its cell by hand, or go on without"
    " it. Sheets: {names}"
)
NOTE_CHECK: Final = "The pages' layout needs your check: open Help calibrate, move the pages that are off, then accept the layout."


def named_of(sheets: Sequence[Sheet]) -> list[tuple[str, Path]]:
    """Each part's name for its grid (its path in the archive when known, a PDF page's number) and its scan."""
    return [(sheet.relative or sheet.name, sheet.path) for sheet in sheets]


def proposed(ctx: JobContext, series: SeriesJob) -> Proposal:
    proposal = propose(named_of(series.sheets))
    quality = proposal.quality
    ctx.log.info(
        f"laid out by {proposal.grid.source} and seams: {len(proposal.solved.positions)} of {len(series.sheets)} on the grid, "
        f"{quality.placed_pct:.0f} % joined by a seam (the verdict's 'placed'), seams {quality.seam_median:.2f}, "
        f"rms {quality.seam_rms_px:.1f} px: {quality.verdict}",
        ctx.step,
    )
    return proposal


def _revision(ctx: JobContext, revision: int | None) -> int:
    """The layout's revision: the one given (an owner's answer's next), else one more than the version's current layout's."""
    return revision if revision is not None else revision_of(ctx.services.store.get(ctx.version_path()) or {})


def _stitched(ctx: JobContext, proposal: Proposal, canvas: Path, method: str, revision: int | None) -> Stitched:
    working = read_working(canvas, PREVIEW_PX)
    parts = proposal.plan.parts
    left = tuple((PurePosixPath(parts[index].name).name, reason) for index, reason in sorted(proposal.left_out.items()))
    layout = publish_layout(ctx, proposal, _revision(ctx, revision))
    return Stitched(working.image, method, len(parts), left, layout=layout)


def _canvas(ctx: JobContext, proposal: Proposal, name: str, longest: int, colour: bool) -> tuple[Path, int, int]:
    tiles, size = proposal.tiles(longest)
    path = render([tile for _index, tile in tiles], Canvas(ctx.local(name), size, colour))
    fullres.write_parts(path, [fullres_parts.tile_part(tile) for _index, tile in tiles], size)
    return path, len(tiles), max(size)


def mosaicked(ctx: JobContext, series: SeriesJob, proposal: Proposal, methods: tuple[str, str], revision: int | None = None) -> StepResult:
    """The layout mosaicked and placed as one map (`methods`: how it is placed, how it was stitched); its picture kept when it waits.
    With sheets of a framed series unframed, an automatic layout waits for them (`wait_unframed`); the owner's layout goes on without
    them, named in the log and in `leftOut` (lesson of 2026-11-24: one sheet held the owner's checked layout and saved points)."""
    unframed = len(by_hand(proposal))
    if unframed and methods[1] != OWNER:
        return wait_unframed(ctx, series, proposal, (methods[1], unframed), revision)
    _note_dropped(ctx, proposal, len(series.sheets))
    path, placed, longest = _canvas(ctx, proposal, CANVAS, CANVAS_MAX_PX, series.colour)
    result = place_map(ctx, series, drawn_of(path, methods[1], longest, framed=False), methods[0], placed)
    if isinstance(result, Waiting):
        ctx.update_version({"help.stitched": publish_stitched(ctx, _stitched(ctx, proposal, path, methods[1], revision), canvas=path)})
    return result


def by_hand(proposal: Proposal) -> list[str]:
    """The names of the sheets left out for a person to place (`BY_HAND`), in the parts' order."""
    parts = proposal.plan.parts
    return [PurePosixPath(parts[index].name).name for index, reason in sorted(proposal.left_out.items()) if reason in BY_HAND]


def names_of(names: Sequence[str]) -> str:
    """At most `NAMES_LOGGED` names, then how many more."""
    more = len(names) - NAMES_LOGGED
    return ", ".join(names[:NAMES_LOGGED]) + (f" and {more} more" if more > 0 else "")


def _note_dropped(ctx: JobContext, proposal: Proposal, total: int) -> None:
    """The owner's layout goes on without the sheets left for a person: the log names them (`leftOut` too)."""
    names = by_hand(proposal)
    if names:
        ctx.log.info(UNFRAMED_DROPPED.format(count=len(names), total=total, names=names_of(names)), ctx.step)


def wait_unframed(
    ctx: JobContext, series: SeriesJob, proposal: Proposal, unframed: tuple[str, int], revision: int | None = None
) -> Waiting:
    """Sheets of a framed series without a confident neat line (`unframed`: how the layout was stitched, how many): a preview of the
    others, those named in `leftOut` as `no-frame`, and the version waiting with `frame-not-found` (never placed without them)."""
    method, count = unframed
    names = names_of(by_hand(proposal))
    ctx.log.info(
        f"{count} of {len(series.sheets)} sheets have no neat line found or no place in their name ({names}): they wait in Help calibrate"
        " to be placed by hand",
        ctx.step,
    )
    path, _placed, _longest = _canvas(ctx, proposal, PREVIEW, PREVIEW_PX, series.colour)
    note = NOTE_BY_HAND.format(count=count, total=len(series.sheets), names=names)
    return wait_stitched(ctx, _stitched(ctx, proposal, path, method, revision), FRAME_NOT_FOUND, note, canvas=path)


def wait_layout(ctx: JobContext, series: SeriesJob, proposal: Proposal, method: str = "names", revision: int | None = None) -> Waiting:
    """The proposal kept for its owner: a preview of it, its files, and the version waiting with `layout-check`."""
    path, _placed, _longest = _canvas(ctx, proposal, PREVIEW, PREVIEW_PX, series.colour)
    return wait_stitched(ctx, _stitched(ctx, proposal, path, method, revision), LAYOUT_CHECK, NOTE_CHECK, canvas=path)
