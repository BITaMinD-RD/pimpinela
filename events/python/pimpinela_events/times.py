"""Where an event is in time (`MODEL.md` 2.3), worked out from what it says: `start`, `duration`, `events.end` and `timeZone`. Everything is an instant, in milliseconds."""
import math
from typing import NamedTuple

from .duration import Duration
from .local_date_time import DAY, LocalDateTime
from .zone import Zone


class Span(NamedTuple):
    """The first and the last instant; the same when the event has no length."""

    start: int
    end: int


class Times:
    @staticmethod
    def span(event, fallback_zone="UTC"):
        """`event`: JSCalendar's `Event` with what Pimpinela adds. `fallback_zone`: the zone an event with no `timeZone` (zoneless, or all day) is read in: that of the query, or of its calendar, or `UTC`
        (the default); `None` is the clock of the device (`Zone.wall_of`), what a person means by a floating time, and `Zone.device()` is its name.

        Nothing for a floating event (a duration alone), and for one whose times cannot be read. With a start and a duration, from the start to the end; with a start alone, or an end alone, both are that
        instant. With an end and a duration, the start is worked out backwards."""
        zone = event["timeZone"] if isinstance(event.get("timeZone"), str) else fallback_zone
        length = None
        if "duration" in event:
            length = Duration.parse(event["duration"])
            if length is None:
                return None
        start, end = (LocalDateTime.parse(event[name]) if name in event else False for name in ("start", "events.end"))
        if start is None or end is None:
            return None

        if start is not False:
            first = Zone.instant_of(start, zone)
            # Days are nominal (the same wall time that many days later), the rest is exact
            return Span(first, Zone.instant_of(start + length.days * DAY, zone) + length.ms if length is not None else first)
        if end is not False:
            last = Zone.instant_of(end, zone)
            if length is None:
                return Span(last, last)
            return Span(Zone.instant_of(Zone.wall_of(last - length.ms, zone) - length.days * DAY, zone), last)
        return None

    @staticmethod
    def in_stretch(span, after=None, before=None):
        """The stretch rule, half open `[after, before)` (`None` is open): an event with a length is in it if it starts before its end and ends after its start; one with no length (or `PT0S`), if
        its instant is in it. A floating event has no span and is in no stretch."""
        if span is None:
            return False
        after = -math.inf if after is None else after
        before = math.inf if before is None else before
        if span.start == span.end:
            return after <= span.start < before
        return span.start < before and span.end > after
