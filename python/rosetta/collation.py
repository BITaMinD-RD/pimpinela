"""The order of texts when sorting: numbers as numbers, ignoring case and accents (like `localeCompare` with `numeric` and `sensitivity: base`)."""
import re
import unicodedata

_PARTS = re.compile(r"(\d+)")


def key(value):
    """A key compared with `<`: the runs of digits by their value; the rest, without accents or case."""
    plain = unicodedata.normalize("NFD", str(value))
    plain = "".join(c for c in plain if not unicodedata.combining(c)).casefold()
    return [(0, int(part), "") if i % 2 else (1, 0, part) for i, part in enumerate(_PARTS.split(plain))]


def compare(a, b):
    """-1, 0 or 1."""
    x, y = key(a), key(b)
    return (x > y) - (x < y)
