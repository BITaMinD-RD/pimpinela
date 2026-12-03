"""An ISO 8601 duration as JSCalendar writes it (RFC 8984, 1.4.6: `P1D`, `PT1H30M`, `P2W`, `PT0S`), told apart in what it is made of, because JSCalendar says that
days and weeks are **nominal** (one calendar day, 23 or 25 hours when the clock changes) and hours, minutes and seconds are **exact**.
"""
import re
from typing import NamedTuple

_PATTERN = re.compile(r"(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:\.(\d{1,9}))?S)?)?", re.ASCII)


class DurationParts(NamedTuple):
    """`days` includes the weeks; `ms` is the exact part."""

    negative: bool
    days: int
    ms: int


class Duration:
    @staticmethod
    def parse(text, signed=False):
        """The parts, or `None` if it is not a duration, or has no part at all (`P`, `PT`). `signed`: a leading `-` is allowed (the gap of a relation, `-PT15M`); JSCalendar's `duration` is never negative."""
        found = _PATTERN.fullmatch(text) if isinstance(text, str) else None
        if not found or (found.group(1) and not signed) or not re.search(r"\d", found.group(0)) or found.group(0).endswith("T"):
            return None
        weeks, days, hours, minutes, seconds = (int(part or 0) for part in found.groups()[1:6])
        fraction = int(found.group(7).ljust(3, "0")[:3]) if found.group(7) else 0
        return DurationParts(bool(found.group(1)), weeks * 7 + days, ((hours * 60 + minutes) * 60 + seconds) * 1000 + fraction)

    @staticmethod
    def is_valid(text):
        """Whether it is a duration that JSCalendar's `duration` accepts."""
        return Duration.parse(text) is not None
