"""What a PDF's dictionaries say (docs/research/M20-import-local.md §3, *PDFs*).

Any value may stand in an object of its own, and `get` then gives only the reference, which equals nothing: a predictor read that way is
missed and the pixels come out wrong without an error. Every value is asked for here.
"""

from pypdf.generic import ArrayObject, DictionaryObject, NullObject, PdfObject


class PdfImageError(ValueError):
    """An image of a PDF that cannot be read: its page is counted without one."""


def value_in(holder: DictionaryObject, key: str) -> PdfObject | None:
    """What `holder` says under `key`, looked up when it only names another object; None when it says nothing."""
    found = holder.get(key)
    value = None if found is None else found.get_object()
    return None if isinstance(value, NullObject) else value


def number_in(holder: DictionaryObject, key: str, default: int = 0) -> int:
    """The whole number `holder` keeps under `key`."""
    value = value_in(holder, key)
    return default if value is None else int(float(str(value)))


def name_in(holder: DictionaryObject, key: str) -> str:
    """The name `holder` keeps under `key`, its slash included; empty without one."""
    value = value_in(holder, key)
    return "" if value is None else str(value)


def flag_in(holder: DictionaryObject, key: str) -> bool:
    return name_in(holder, key) == "True"


def numbers_of(value: PdfObject | None) -> list[float]:
    """The numbers of an array; none when it is no array."""
    found = None if value is None else value.get_object()
    return [float(str(item.get_object())) for item in found] if isinstance(found, ArrayObject) else []


def inside(holder: DictionaryObject, key: str) -> DictionaryObject:
    """The dictionary `holder` keeps under `key`; an empty one when it keeps none."""
    found = value_in(holder, key)
    return found if isinstance(found, DictionaryObject) else DictionaryObject()
