"""CNES's GEODES portal as the pipeline uses it (docs/research/M32-spot.md §2, which names the official page of each field).

`POST /api/stac/search` finds a scene's item again by its `scene_id` (no key); its data file is the `.zip` asset with the role `data`,
whose description says its size and MD5. The file is a GET of the asset's address with the owner's key in `X-API-Key`, redirects followed
by hand: the key goes to the portal alone, never to the host a redirect names, and never into a log or a document.
"""

import re
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from http import HTTPStatus
from typing import Final
from urllib.parse import urljoin, urlsplit

import httpx

SEARCH_PATH: Final = "/api/stac/search"
KEY_HEADER: Final = "X-API-Key"
MAX_HOPS: Final = 5
_SIZE = re.compile(r"File size:\s*(\d+)")
_MD5 = re.compile(r"Checksum MD5:\s*([0-9a-fA-F]{32})\b")
_REFUSED: Final = frozenset({HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN})
# A storage host the portal redirected to, which never saw the key: the address it was given is refused or too old.
STORAGE_REFUSED: Final = _REFUSED | {HTTPStatus.GONE}
# The file is on CNES's tapes, or the portal is busy or down: asked again later.
_LATER: Final = frozenset({HTTPStatus.ACCEPTED, HTTPStatus.REQUEST_TIMEOUT})
_SERVER_ERRORS: Final = 500


class GeodesError(RuntimeError):
    """The portal answered with something the pipeline cannot use."""


class KeyRefusedError(GeodesError):
    """The portal refuses the owner's key."""


class QuotaError(GeodesError):
    """Too many requests for the key (429)."""


class NotReadyError(GeodesError):
    """The portal has no answer yet: asked again later."""


class NoFileError(GeodesError):
    """The scene has no data file the pipeline can read."""


@dataclass(frozen=True)
class SpotFile:
    """A scene's data file: its address on the portal, its size (0: not said) and its MD5 (None: not said)."""

    url: str
    size: int
    md5: str | None


def _record(value: object) -> Mapping[str, object]:
    return value if isinstance(value, dict) else {}


def _items(value: object) -> list[object]:
    return value if isinstance(value, list) else []


def _is_archive(asset: Mapping[str, object]) -> bool:
    return "data" in _items(asset.get("roles")) and str(asset.get("title", "")).lower().endswith(".zip")


def _file_of(asset: Mapping[str, object], portal: str) -> SpotFile:
    url, text = str(asset.get("href", "")), str(asset.get("description", ""))
    if urlsplit(url).netloc != urlsplit(portal).netloc:
        raise NoFileError("the scene's file is not on CNES's portal")
    size, md5 = _SIZE.search(text), _MD5.search(text)
    return SpotFile(url, int(size.group(1)) if size else 0, md5.group(1).lower() if md5 else None)


def _refusal(status: int) -> GeodesError:
    """What an answer that is not a 2xx means."""
    if status in _REFUSED:
        return KeyRefusedError(f"CNES refused the key (HTTP {status})")
    if status == HTTPStatus.TOO_MANY_REQUESTS:
        return QuotaError("CNES limits the requests of this key")
    later = status in _LATER or status >= _SERVER_ERRORS
    return NotReadyError(f"CNES answered HTTP {status}") if later else NoFileError(f"CNES answered HTTP {status}")


def check_status(response: httpx.Response) -> None:
    """The portal's refusals, each as its own error; a 2xx that holds an answer passes (202: not ready yet)."""
    if not response.is_success or response.status_code in _LATER:
        raise _refusal(response.status_code)


def _search(http: httpx.Client, portal: str, dataset: str, scene_id: str) -> list[Mapping[str, object]]:
    """The catalogue's items for the scene."""
    query = {"dataset": {"in": [dataset]}, "scene_id": {"eq": scene_id}}
    try:
        response = http.post(portal + SEARCH_PATH, json={"page": 1, "limit": 1, "query": query}, follow_redirects=False)
    except httpx.TransportError as error:
        raise NotReadyError(f"CNES's catalogue is unreachable ({type(error).__name__})") from error
    check_status(response)
    try:
        return [_record(feature) for feature in _items(_record(response.json()).get("features"))]
    except ValueError as error:
        raise NotReadyError("CNES's catalogue answered no JSON") from error


def _archives(item: Mapping[str, object], scene_id: str) -> list[Mapping[str, object]]:
    """The item's zips; none when it is another scene's."""
    if not _names(item, scene_id):
        return []
    assets = [_record(asset) for asset in _record(item.get("assets")).values()]
    return [asset for asset in assets if _is_archive(asset)]


def find_file(http: httpx.Client, portal: str, dataset: str, scene_id: str) -> SpotFile:
    """The data file of the scene `scene_id` of `dataset`, asked of the catalogue again (an address is never stored)."""
    found = _search(http, portal, dataset, scene_id)
    archives = [archive for item in found for archive in _archives(item, scene_id)]
    if not archives:
        raise NoFileError("the scene has no .zip file at CNES")
    return _file_of(archives[0], portal)


def _names(item: Mapping[str, object], scene_id: str) -> bool:
    return _record(item.get("properties")).get("scene_id") == scene_id


def _sent(http: httpx.Client, address: str, headers: Mapping[str, str]) -> httpx.Response:
    """The answer's head; none in time (a product read from tape) is asked for again later."""
    try:
        return http.send(http.build_request("GET", address, headers=headers), stream=True, follow_redirects=False)
    except httpx.TransportError as error:
        raise NotReadyError(f"CNES did not start the download ({type(error).__name__})") from error


def _check_hop(response: httpx.Response, at_home: bool) -> None:
    if at_home or response.status_code not in STORAGE_REFUSED:
        check_status(response)


@contextmanager
def open_file(http: httpx.Client, url: str, key: str, headers: Mapping[str, str]) -> Iterator[httpx.Response]:
    """The file's answer after its redirects, the key sent to the first address's host alone.

    Only the portal can refuse the key: another host's `STORAGE_REFUSED` is handed on as it is, for a fresh address to be asked."""
    home, address = urlsplit(url).netloc, url
    for _hop in range(MAX_HOPS):
        at_home = urlsplit(address).netloc == home
        sent = {**headers, KEY_HEADER: key} if at_home else dict(headers)
        response = _sent(http, address, sent)
        try:
            if not response.is_redirect:
                _check_hop(response, at_home)
                yield response
                return
            address = urljoin(address, response.headers["location"])
        finally:
            response.close()
    raise NotReadyError("CNES's download kept redirecting")
