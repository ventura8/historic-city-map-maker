"""Expose a published WebP mosaic as a georeferenced raster for the two-input archive join."""

import sqlite3
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path

from hcm_pipeline.raster import gdal


def _tile_bytes(path: str) -> bytes:
    with gdal.VSIFile(path, "rb") as tile:
        return tile.read()


def _tiles(root: str, zoom: int) -> Iterator[tuple[int, int, int, bytes]]:
    for column in gdal.ReadDir(f"{root}/{zoom}") or ():
        for name in gdal.ReadDir(f"{root}/{zoom}/{column}") or ():
            row = int(Path(name).stem)
            yield zoom, int(column), (1 << zoom) - 1 - row, _tile_bytes(f"{root}/{zoom}/{column}/{name}")


def mosaic_raster(source: Path) -> Path:
    """Copy the highest zoom's compressed tiles into an MBTiles dataset GDAL can warp. Missing tiles remain transparent."""
    target = source.with_suffix(".mbtiles")
    if target.exists():
        return target
    root = f"/vsipmtiles/{source}"
    zoom = max(int(name) for name in gdal.ReadDir(root) if name.isdecimal())
    pending = target.with_suffix(".partial")
    pending.unlink(missing_ok=True)
    with closing(sqlite3.connect(pending)) as db:
        db.execute("CREATE TABLE metadata (name TEXT, value TEXT)")
        db.execute("INSERT INTO metadata VALUES ('format', 'webp')")
        db.execute("CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)")
        db.executemany("INSERT INTO tiles VALUES (?, ?, ?, ?)", _tiles(root, zoom))
        db.execute("CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row)")
        db.commit()
    pending.replace(target)
    return target
