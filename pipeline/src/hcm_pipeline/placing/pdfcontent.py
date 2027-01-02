"""A PDF page's drawing read one operator at a time (docs/research/M20-import-local.md §3, *PDFs*).

Only where the images are placed matters, so nothing but the operators and what stands right before each is kept: a map drawn in
millions of lines over its scan costs its text, not a list of everything in it. What is malformed (a stray bracket, a string never
closed) is passed over, as viewers do, and the rest still counts.
"""

import re
from collections import deque
from collections.abc import Iterator
from typing import Final

# A comment, the start of a string, a string in hexadecimal digits or a dictionary's sign, a name, a number or an operator, a bracket.
TOKEN: Final = re.compile(rb"%[^\r\n]*|\(|<<|>>|<[^<>]*>|/[^\s()<>\[\]{}/%]*|[^\s()<>\[\]{}/%]+|[)\[\]{}<>]")
# Inside a string: an escaped character, or a bracket that nests.
NESTING: Final = re.compile(rb"\\.|[()]", re.DOTALL)
# A picture inside the drawing itself: `BI ... ID <bytes> EI`.
PICTURE_START: Final = b"ID"
PICTURE_END: Final = re.compile(rb"\sEI(?=\s|$)")
OPERATOR: Final = re.compile(rb"[A-Za-z'\"][A-Za-z0-9*'\"]*")
NUMBER: Final = re.compile(rb"[+-]?(\d+\.?\d*|\.\d+)")
ESCAPED: Final = re.compile(rb"#([0-9A-Fa-f]{2})")
# One more than the longest list of operands we read (`cm` takes six): a longer one is seen to be too long.
OPERANDS: Final = 7

Operand = float | str | None


def _after_string(content: bytes, start: int) -> int:
    """Where the string that opens just before `start` ends; the end of the content when it never does."""
    depth = 1
    for found in NESTING.finditer(content, start):
        depth += {b"(": 1, b")": -1}.get(found.group(), 0)
        if depth == 0:
            return found.end()
    return len(content)


def _after(content: bytes, token: bytes, end: int) -> int:
    """Where to read on after `token`: past a string's text or a picture's bytes."""
    if token == b"(":
        return _after_string(content, end)
    if token == PICTURE_START:
        found = PICTURE_END.search(content, end)
        return found.end() if found else len(content)
    return end


def _operand(token: bytes) -> Operand:
    """A number, or a name with its escapes read (`/Im#31` is `/Im1`); None for anything else."""
    if token.startswith(b"/"):
        return ESCAPED.sub(lambda found: bytes.fromhex(found.group(1).decode()), token).decode("utf-8", "replace")
    return float(token) if NUMBER.fullmatch(token) else None


def operators(content: bytes) -> Iterator[tuple[str, list[Operand]]]:
    """Each operator of the drawing with the operands before it (the last `OPERANDS` of them)."""
    operands: deque[bytes] = deque(maxlen=OPERANDS)
    at = 0
    while found := TOKEN.search(content, at):
        token = found.group()
        at = _after(content, token, found.end())
        if OPERATOR.fullmatch(token):
            yield token.decode(), [_operand(operand) for operand in operands]
            operands.clear()
        elif not token.startswith(b"%"):
            operands.append(token)
