"""A PDF page's drawing read one operator at a time (docs/research/M20-import-local.md §3, *PDFs*).

Only where the images are placed matters, so nothing but the operators and what stands right before each is kept: a map drawn in
millions of lines over its scan costs its text, not a list of everything in it. What is malformed (a stray bracket, a string never
closed) is passed over, as viewers do, and the rest still counts.
"""

import re
from collections import deque
from collections.abc import Iterator
from itertools import islice
from typing import Final

# A comment, the start of a string, a string in hexadecimal digits or a dictionary's sign, a name, a number or an operator, a bracket.
# A zero byte is white space too.
TOKEN: Final = re.compile(rb"%[^\r\n]*|\(|<<|>>|<[^<>]*>|/[^\s\x00()<>\[\]{}/%]*|[^\s\x00()<>\[\]{}/%]+|[)\[\]{}<>]")
# Inside a string: an escaped character, or a bracket that nests.
NESTING: Final = re.compile(rb"\\.|[()]", re.DOTALL)
# A picture inside the drawing itself: `BI ... ID <bytes> EI`. Nothing says how many bytes: it ends at an `EI` after which the drawing goes
# on. White space stands before it mostly, not always (`~>EI`, or the last byte itself).
PICTURE_START: Final = b"ID"
PICTURE_END: Final = re.compile(rb"EI(?=[\s\x00()<>\[\]{}/%]|\Z)")
# How many signs after an `EI` are looked at, as qpdf does (the next picture's own bytes are never nearer), how far its text may go on, and
# how many such places are tried.
LOOKED_AT: Final = 10
LONGEST_STRING: Final = 1 << 16
PLACES: Final = 100
# What a drawing may hold: a comment, a name, a dictionary's signs, a string in digits, a list's brackets, a number; and every word.
SOUND: Final = re.compile(rb"%.*|/.*|<<|>>|<[\s\x000-9A-Fa-f]*>|[\[\]]|[+.\-\d]+", re.DOTALL)
WORDS: Final = frozenset(
    b"b b* B B* BDC BI BMC BT BX c cm CS cs d d0 d1 Do DP EI EMC ET EX f F f* G g gs h i ID j J K k l m M MP n q Q re RG rg ri s S SC sc "
    b"SCN scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts Tw Tz v w W W* y ' \" true false null".split()
)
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


def _sound(content: bytes, found: re.Match[bytes]) -> bool:
    """One sign that a drawing may hold: no byte of a picture's."""
    token = found.group()
    if token == b"(":
        # One more byte than the string may have: one that is never closed reaches it.
        ahead = content[found.end() : found.end() + LONGEST_STRING] + b" "
        return _after_string(ahead, 0) < len(ahead)
    return token in WORDS or SOUND.fullmatch(token) is not None


def _goes_on(content: bytes, at: int) -> bool:
    """The drawing goes on at `at`, or ends: the next signs are ones it may hold."""
    for _ in range(LOOKED_AT):
        found = TOKEN.search(content, at)
        if found is None or found.group() == PICTURE_START:
            break
        if not _sound(content, found):
            return False
        at = _after(content, found.group(), found.end())
    return True


def _after_picture(content: bytes, start: int) -> int:
    """Where the picture that starts at `start` ends; at its first `EI` when the drawing goes on after none, at the end without one."""
    first = PICTURE_END.search(content, start)
    if first is None:
        return len(content)
    places = (found.end() for found in islice(PICTURE_END.finditer(content, start), PLACES))
    return next((end for end in places if _goes_on(content, end)), first.end())


def _after(content: bytes, token: bytes, end: int) -> int:
    """Where to read on after `token`: past a string's text or a picture's bytes."""
    if token == b"(":
        return _after_string(content, end)
    return _after_picture(content, end) if token == PICTURE_START else end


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
