"""The two kinds of date and time of JSCalendar (RFC 8984, 1.4.4 and 1.4.5), as whole numbers so that they can be added and compared:

- a LocalDateTime (`2026-12-30T09:00:00`, no zone) is a **wall time**: the milliseconds since 1970-01-01T00:00:00 as if the wall were in UTC. It means nothing by itself;
  a zone (`Zone`) gives the instant it is.
- a UTCDateTime (`2026-12-30T08:00:00Z`) is an **instant**: the milliseconds since 1970-01-01T00:00:00Z.

Only what the calendar needs: years 0001 to 9999, whole seconds in the text of an instant and a fraction of up to three digits in a wall time that has one. The calendar is the proleptic
Gregorian one and is worked out here (`days_from_civil`, `civil_from_days`) and not with `datetime`, so that a year past 9999, which a rule that is walked to its end looks at, is not an error.
"""
import re

_LOCAL = re.compile(r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?", re.ASCII)

DAY = 86400000
HOUR = 3600000
MINUTE = 60000


def days_from_civil(year, month, day):
    """Days since 1970-01-01 of a date of the proleptic Gregorian calendar; a month or a day outside its range carries over (month 13 is January of the next year, day 0 the last of the month before)."""
    year += (month - 1) // 12
    month = (month - 1) % 12 + 1
    year -= month <= 2
    era = year // 400
    of_era = year - era * 400
    of_year = (153 * (month + (-3 if month > 2 else 9)) + 2) // 5
    of_era_day = of_era * 365 + of_era // 4 - of_era // 100 + of_year
    return era * 146097 + of_era_day - 719468 + day - 1


def civil_from_days(days):
    """`(year, month, day)` of the day that is that many days since 1970-01-01."""
    days += 719468
    era = days // 146097
    of_era = days - era * 146097
    of_year = (of_era - of_era // 1460 + of_era // 36524 - of_era // 146096) // 365
    year = of_year + era * 400
    in_year = of_era - (365 * of_year + of_year // 4 - of_year // 100)
    shifted = (5 * in_year + 2) // 153
    day = in_year - (153 * shifted + 2) // 5 + 1
    month = shifted + (3 if shifted < 10 else -9)
    return year + (month <= 2), month, day


class LocalDateTime:
    DAY = DAY

    @staticmethod
    def _make(year, month, day, hour, minute, second, milli):
        return days_from_civil(year, month, day) * DAY + hour * HOUR + minute * MINUTE + second * 1000 + milli

    @staticmethod
    def parse(text):
        """The wall time, or `None` if it is not a LocalDateTime of the calendar (a month 13, a 30th of February, a `Z`...)."""
        found = _LOCAL.fullmatch(text) if isinstance(text, str) else None
        if not found:
            return None
        year, month, day, hour, minute, second = (int(part) for part in found.groups()[:6])
        milli = int(found.group(7).ljust(3, "0")[:3]) if found.group(7) else 0
        if year < 1 or month < 1 or month > 12 or day < 1 or hour > 23 or minute > 59 or second > 59:
            return None
        wall = LocalDateTime._make(year, month, day, hour, minute, second, milli)
        return wall if civil_from_days(wall // DAY)[2] == day else None

    @staticmethod
    def format(wall):
        """`2026-12-30T09:00:00`, with `.123` only if there are milliseconds."""
        year, month, day = civil_from_days(wall // DAY)
        in_day = wall % DAY
        text = f"{year:04d}-{month:02d}-{day:02d}T{in_day // HOUR:02d}:{in_day % HOUR // MINUTE:02d}:{in_day % MINUTE // 1000:02d}"
        milli = in_day % 1000
        return f"{text}.{milli:03d}".rstrip("0") if milli else text

    @staticmethod
    def parse_utc(text):
        """The instant of a UTCDateTime (`2026-12-30T08:00:00Z`), or `None` if it is not one."""
        if not isinstance(text, str) or not text.endswith("Z"):
            return None
        return LocalDateTime.parse(text[:-1])

    @staticmethod
    def format_utc(instant):
        """`2026-12-30T08:00:00Z`."""
        return f"{LocalDateTime.format(instant)}Z"
