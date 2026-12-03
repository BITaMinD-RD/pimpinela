"""The conditions `after` and `before` of a query (`MODEL.md` 2.3, 3.2): "in the stretch `[after, before)`". They are one question and not two, because a recurring event that is not
expanded is in the stretch if **one of its times** is both after `after` and before `before`: so the two of a condition are joined into the single internal condition `@stretch`
before the filter is looked at, and that is what the table of conditions (`conditions.py`) knows.

A bound with no `Z` is a LocalDateTime and is read in the `timeZone` of the query; that is the only thing that zone is for. `after` and `before` of different conditions (an `AND` of two) are
two stretches. Names that start with `@` are internal and never accepted from a client. The bounds of a stretch are instants (whole milliseconds) in a dict `{"after", "before"}`; one that is
missing or `None` is open.
"""
import math

from pimpinela_core.errors import StoreError

from .duration import Duration
from .local_date_time import DAY, LocalDateTime
from .occurrence import Occurrence
from .recurrence import Recurrence
from .times import Times
from .zone import Zone

# The name of the internal condition
CONDITION = "@stretch"


def _bound(filter, name, zone):
    """The instant of `after` or `before` in a condition (`None` if it is not there). `invalidArguments` if it is neither a UTCDateTime nor a LocalDateTime."""
    if name not in filter:
        return None
    value = filter[name]
    instant = LocalDateTime.parse_utc(value)
    if instant is not None:
        return instant
    wall = LocalDateTime.parse(value)
    if wall is None:
        raise StoreError("invalidArguments", f"{name} must be a UTCDateTime (2026-12-30T08:00:00Z) or a LocalDateTime of the zone of the query (2026-12-30T09:00:00)")
    return Zone.to_instant(zone, wall)


class Stretch:
    CONDITION = CONDITION

    @staticmethod
    def rewrite(filter, zone="UTC"):
        """The same filter with each `after` and `before` of a condition turned into one `@stretch`. `zone`: the `timeZone` of the query, where a bound with no `Z` is read (that is all it is for).
        Fails with `invalidArguments` for an `after` or `before` that is not a UTCDateTime or a LocalDateTime and `unsupportedFilter` for an internal name."""
        if not isinstance(filter, dict):
            return filter
        if "operator" in filter:
            conditions = filter.get("conditions")
            return {**filter, "conditions": [Stretch.rewrite(part, zone) for part in conditions] if isinstance(conditions, list) else conditions}
        rest = {name: value for name, value in filter.items() if name not in ("after", "before")}
        internal = next((name for name in rest if name.startswith("@")), None)
        if internal is not None:
            raise StoreError("unsupportedFilter", internal)
        if "after" not in filter and "before" not in filter:
            return filter
        return {**rest, CONDITION: {"after": _bound(filter, "after", zone), "before": _bound(filter, "before", zone)}}

    @staticmethod
    def window(filter, zone="UTC"):
        """The `after` and `before` that every event of the answer has to respect: those of the condition itself or of the conditions it is an `AND` of, not those inside an `OR` or a `NOT`
        (which can only be looked at one event at a time)."""
        if not isinstance(filter, dict):
            return {}
        if "operator" in filter:
            if filter["operator"] != "AND" or not isinstance(filter.get("conditions"), list):
                return {}
            parts = [Stretch.window(part, zone) for part in filter["conditions"]]
            afters = [part["after"] for part in parts if part.get("after") is not None]
            befores = [part["before"] for part in parts if part.get("before") is not None]
            return {"after": max(afters) if afters else None, "before": min(befores) if befores else None}
        return {"after": _bound(filter, "after", zone), "before": _bound(filter, "before", zone)}

    @staticmethod
    def wall_window(event, zone, bounds):
        """Which wall times in a zone an occurrence in the stretch can have: a day more at each side for the changes of offset, and the length of the event before `after`, because an
        occurrence that began earlier is still in it. `event`: with a `start`. Returns `{"from", "to"}`, wall times, open (infinite) where the bound is."""
        length = Duration.parse(event.get("duration"))
        slack = 2 * DAY
        after, before = bounds.get("after"), bounds.get("before")
        return {
            "from": -math.inf if after is None or not math.isfinite(after) else Zone.to_wall(zone, after) - (length.days * DAY + length.ms if length else 0) - slack,
            "to": math.inf if before is None or not math.isfinite(before) else Zone.to_wall(zone, before) + slack,
        }

    @staticmethod
    def matches(row, bounds):
        """The test of `@stretch` over a row of a query (see `EventStore`): the row says its `@span` (an occurrence or an event that is not recurring), or is a recurring event that was not
        expanded and has `@recurring`, which is in if any of its times is."""
        after, before = bounds.get("after"), bounds.get("before")
        if not row.get("@recurring"):
            return Times.in_stretch(row.get("@span"), after, before)
        # A rule that never ends has times as late as one wants: with nothing that closes the stretch, one of them is in it
        if before is None and Recurrence.is_unbounded(row):
            return True
        zone = row["timeZone"] if isinstance(row.get("timeZone"), str) else row["@zone"]
        window = Stretch.wall_window(row, zone, bounds)
        return any(Times.in_stretch(Times.span(Occurrence.make(row, id), row["@zone"]), after, before) for id in Recurrence.ids(row, window))
