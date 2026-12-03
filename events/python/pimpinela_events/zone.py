"""What a time zone does, with the zone database the platform has (`zoneinfo`, which reads the system's one, or the `tzdata` package if it is installed) and nothing else: no zone database
ships with the package. A zone is an IANA name (`Europe/Madrid`, `UTC`). It tells the offset at an instant and so changes between a wall time (`LocalDateTime`) and an instant.

A wall time that does not exist (the hour skipped when the clock goes forward) is read with the offset from before the change, and one that happens twice (the hour
repeated when it goes back) is the first of the two, as RFC 8984, 4.7.2 and RFC 5545, 3.3.5 say.
"""
import os
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .local_date_time import DAY, LocalDateTime, civil_from_days, days_from_civil

_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
_zones = {}


def _zone(name):
    """The `ZoneInfo` of a name, or `None` if the platform does not know it (the answer is kept)."""
    if name not in _zones:
        try:
            _zones[name] = ZoneInfo(name)
        except (ValueError, OSError, KeyError):  # ZoneInfoNotFoundError is a KeyError; a name with `..` is a ValueError; a folder is an OSError
            _zones[name] = None
    return _zones[name]


class Zone:
    @staticmethod
    def is_known(name):
        """Whether the platform knows a zone with that name."""
        return isinstance(name, str) and name != "" and _zone(name) is not None

    @staticmethod
    def to_wall(name, instant):
        """The wall time in that zone at that instant. Fails with `ValueError` if the zone is not known."""
        if name == "UTC":
            return instant
        return instant + Zone.offset_at(name, instant)

    @staticmethod
    def offset_at(name, instant):
        """The offset from UTC at that instant, in milliseconds. Fails with `ValueError` if the zone is not known."""
        if name == "UTC":
            return 0
        zone = _zone(name)
        if zone is None:
            raise ValueError(f"unknown time zone {name}")
        try:
            offset = (_EPOCH + timedelta(milliseconds=instant)).astimezone(zone).utcoffset()
        except OverflowError:  # the first and the last day that `datetime` has
            return 0
        return offset // timedelta(milliseconds=1)

    @staticmethod
    def to_instant(name, wall):
        """The instant at which the clocks of that zone show that wall time."""
        if name == "UTC":
            return wall
        # The offsets in force a day before and a day after (there is never more than one change within two days)
        offsets = list(dict.fromkeys([Zone.offset_at(name, wall - DAY), Zone.offset_at(name, wall + DAY)]))
        valid = [wall - offset for offset in offsets if Zone.offset_at(name, wall - offset) == offset]
        # None: the wall time was skipped, and the offset from before the change is used. Two: it is repeated, and the first is the one
        return min(valid) if valid else wall - offsets[0]

    @staticmethod
    def device():
        """The zone the device is in, as a name of the platform's database (the variable `TZ`, or the system's own setting); `None` if the platform does not say or says one it does not know.
        The device clock is what `wall_of` and `instant_of` use for a zone of `None`."""
        name = os.environ.get("TZ")
        if name is None:
            try:
                with open("/etc/timezone", encoding="utf-8") as file:
                    name = file.read().strip()
            except OSError:
                name = None
            if not name:
                try:
                    link = os.path.realpath("/etc/localtime")
                    name = link.split("zoneinfo/", 1)[1] if "zoneinfo/" in link else None
                except OSError:
                    name = None
        name = name.lstrip(":") if name else name
        return name if Zone.is_known(name) else None

    @staticmethod
    def wall_of(instant, zone):
        """Like `to_wall`, and also for the **floating** zone, `None`, which is the clock of the device: what an event with no `timeZone` means to the person who has it in front of them."""
        if zone is not None:
            return Zone.to_wall(zone, instant)
        seconds, milli = divmod(instant, 1000)
        try:
            moment = time.localtime(seconds)
        except (OverflowError, OSError, ValueError):
            return instant
        return (days_from_civil(moment.tm_year, moment.tm_mon, moment.tm_mday) * DAY + (moment.tm_hour * 3600 + moment.tm_min * 60 + moment.tm_sec) * 1000 + milli)

    @staticmethod
    def instant_of(wall, zone):
        """Like `to_instant`, and also for the floating zone, `None`, the clock of the device. A wall time its clock skips is read with the offset from before, and one it repeats is the first."""
        if zone is not None:
            return Zone.to_instant(zone, wall)
        year, month, day = civil_from_days(wall // DAY)
        in_day = wall % DAY
        try:
            local = datetime(year, month, day, in_day // 3600000, in_day % 3600000 // 60000, in_day % 60000 // 1000)  # fold=0: the first of a repeated time, the offset from before for a skipped one
            return round(local.timestamp()) * 1000 + in_day % 1000
        except (OverflowError, OSError, ValueError):
            return wall
