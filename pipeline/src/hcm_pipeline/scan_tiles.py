"""The georeferencer's sharper scan as tiles in one file (`scan-tiles.bin`, docs/research/M3-interfaces.md §10.4).

A browser decodes a JPEG whole: a 16,384 px picture is about 1 GiB of RGBA. The sharper scan is therefore cut into
square JPEG tiles of `SCAN_TILE_PX` and packed in one object, so the scan pane decodes only the tiles it shows. The file,
little-endian: `HCMT`, then five `uint32` (the format's version, the tile's side, the picture's width and height, the
number of tiles), then one `uint32` per tile plus one (each tile's first byte, row by row; the last is the file's
length), then the tiles' JPEG bytes. `packages/ui/src/admin/georef/scan-tiles.ts` reads the same layout.
"""

import io
import struct
from collections.abc import Iterable, Iterator, Sequence
from typing import BinaryIO, Final

from hcm_pipeline.images import UInt8Array

MAGIC: Final = b"HCMT"
FORMAT_VERSION: Final = 1
HEADER: Final = struct.Struct("<4s5I")


def cut(image: UInt8Array, tile: int) -> Iterator[UInt8Array]:
    """`image` as tiles of at most `tile` px a side, row by row (the last of a row and the last row may be smaller)."""
    height, width = (int(side) for side in image.shape[:2])
    for top in range(0, height, tile):
        for left in range(0, width, tile):
            yield image[top : top + tile, left : left + tile]


def pack(tiles: Sequence[bytes], size: tuple[int, int], tile: int) -> bytes:
    """The tiles' file: the header, the offsets, the tiles (`size` is the whole picture's width and height)."""
    output = io.BytesIO()
    write(output, tiles, size, tile, len(tiles))
    return output.getvalue()


def write(output: BinaryIO, tiles: Iterable[bytes], size: tuple[int, int], tile: int, count: int) -> None:
    """Append JPEGs one at a time, then fill the reserved offset table."""
    width, height = size
    output.write(HEADER.pack(MAGIC, FORMAT_VERSION, tile, width, height, count))
    first = HEADER.size + 4 * (count + 1)
    output.seek(first)
    offsets = [first]
    for _index, encoded in zip(range(count), tiles, strict=True):
        output.write(encoded)
        offsets.append(output.tell())
    output.seek(HEADER.size)
    output.write(struct.pack(f"<{len(offsets)}I", *offsets))
