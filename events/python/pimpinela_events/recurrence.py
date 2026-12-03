"""The times of a recurring event: which wall times its `recurrenceRules` give, less what `excludedRecurrenceRules` and `recurrenceOverrides` take out and plus the keys of
`recurrenceOverrides` that the rules do not give (`MODEL.md` 2.5). They are the **recurrence ids**: LocalDateTimes in the zone of the event, before any override moves them. Because
they are wall times, an occurrence keeps its hour when the clock changes, and the steps of `hourly`, `minutely` and `secondly` are plain arithmetic on the wall (a local time that a
zone does not have, in the hour that goes forward, is still given here: it is the zone that places it).

The RecurrenceRule of RFC 8984 (4.3.2) is understood as RFC 5545 (3.3.10) gives it, for the Gregorian calendar. What is not understood is refused with its name instead of being guessed
(`Recurrence.check` says why a rule is not understood; a store refuses it in `set`, and fails a query that has to expand it with `unsupportedFilter`):

- `frequency`: `yearly`, `monthly`, `weekly`, `daily`, `hourly`, `minutely`, `secondly`;
- `interval`, `count` (the start is the first one and counts; the excluded ones count too), `until` (a LocalDateTime, included), never `count` and `until` together;
- `byMonth` (`["12"]`), `byWeekNo` (also negative, from the end), `byYearDay` (also negative), `byMonthDay` (also negative), `byDay` (`{"day": "mo", "nthOfPeriod": 2}`), `byHour`,
  `byMinute`, `bySecond` (60 is accepted and never matches: a wall time has no leap second), `bySetPosition` (also negative);
- `firstDayOfWeek` (`mo` by default): where a week starts, for `weekly` and for `byWeekNo`.

Each part expands or limits as the table of RFC 5545 says: a part that is finer than the frequency (`byHour` in a `daily` rule, `byMonth` in a `yearly` one...) expands the period into
more times, and one that is coarser or the same (`byMonth` in a `daily` rule, `byHour` in an `hourly` one...) lets only some through. The day parts are all limits on the days that the
period has (a day that a month does not have, the 31st or the 29th of February, is skipped, not moved); when none of `byDay`, `byMonthDay`, `byYearDay` or `byWeekNo` says which day
(in `weekly`, `monthly` and `yearly`), the day comes from the start (its weekday, its day of the month, its month and day), and so does a time part that is not given (the hour of
the start for `daily` and longer, its minute for `hourly` and longer...). `nthOfPeriod` is the nth weekday of the month in a `monthly` rule and in a `yearly` one with `byMonth`,
of the year in a `yearly` one without, and is not understood anywhere else, nor with `byWeekNo`. `bySetPosition` picks times of the set that each period gives (all of its parts
applied, those before the start still in it), before `count` and `until` are looked at. `byYearDay` and `byWeekNo` in a rule that is not `yearly`, which RFC 5545 forbids, only
limit.

Not understood: `rscale` other than `gregorian`, `skip` other than `omit` (so a month that is a leap month, `"6L"`, either), and what the RFC does not have.

The numbers of a rule are whole numbers (`int`): a `2.0` is not one here, as `bool` is not either.
"""
import json
import math
import re
from types import SimpleNamespace

from pimpinela_core.errors import StoreError

from .local_date_time import DAY, HOUR, MINUTE, LocalDateTime, civil_from_days, days_from_civil

DAYS = ["su", "mo", "tu", "we", "th", "fr", "sa"]
FREQUENCIES = ["yearly", "monthly", "weekly", "daily", "hourly", "minutely", "secondly"]
_KEYS = ["@type", "frequency", "interval", "count", "until", "rscale", "skip", "firstDayOfWeek", "byDay", "byMonthDay", "byMonth", "byYearDay", "byWeekNo", "byHour", "byMinute", "bySecond",
         "bySetPosition"]
_LISTS = [
    ("byMonthDay", 1, 31, True, "days, 1 to 31 or -1 to -31"), ("byYearDay", 1, 366, True, "days, 1 to 366 or -1 to -366"), ("byWeekNo", 1, 53, True, "weeks, 1 to 53 or -1 to -53"),
    ("bySetPosition", 1, 366, True, "positions, 1 to 366 or -1 to -366"), ("byHour", 0, 23, False, "hours, 0 to 23"), ("byMinute", 0, 59, False, "minutes, 0 to 59"),
    ("bySecond", 0, 60, False, "seconds, 0 to 60"),
]
# The last wall time that a LocalDateTime can say (9999-12-31T23:59:59.999)
_LAST = 253402300799999


def _whole(n):
    return isinstance(n, int) and not isinstance(n, bool)


def _weekday(day):
    """0 for Sunday."""
    return (day % 7 + 11) % 7


def _size(year, month):
    """How many days the month has."""
    return days_from_civil(year, month + 1, 1) - days_from_civil(year, month, 1)


def _week_year_start(year, wkst):
    """The first day of week 1 of the year: the first week with four days in the year (`wkst`: the first day of the week, 0 for Sunday)."""
    first = days_from_civil(year, 1, 1)
    before = (_weekday(first) - wkst + 7) % 7
    return first - before if before <= 3 else first + 7 - before


def _week_of(day, wkst):
    """`(week, weeks)`: the week of the year the day is in (it may be of the year before or after) and how many weeks that year has."""
    year = civil_from_days(day)[0]
    if day >= _week_year_start(year + 1, wkst):
        year += 1
    elif day < _week_year_start(year, wkst):
        year -= 1
    start = _week_year_start(year, wkst)
    return (day - start) // 7 + 1, (_week_year_start(year + 1, wkst) - start) // 7


def _sorted(values):
    return sorted(set(values)) if values is not None else None


def _compile(rule, start):
    """What a rule says, read once for a start: the lists sorted, the days it leaves to the start filled in, the time of the start for the parts it does not give."""
    frequency, interval = rule["frequency"], rule.get("interval", 1)
    start_day = start // DAY
    first = civil_from_days(start_day)
    in_day = start % DAY
    wkst = DAYS.index(rule.get("firstDayOfWeek") or "mo")
    by_day = [{"weekday": DAYS.index(n["day"]), "nth": n.get("nthOfPeriod")} for n in rule["byDay"]] if rule.get("byDay") is not None else None
    month_days = rule.get("byMonthDay")
    months = _sorted([int(m) for m in rule["byMonth"]]) if rule.get("byMonth") is not None else None
    # The day that the start gives to what does not say it (RFC 5545 3.3.10: what is not in the rule comes from DTSTART)
    if by_day is None and month_days is None:
        if frequency == "weekly":
            by_day = [{"weekday": _weekday(start_day), "nth": None}]
        elif frequency == "monthly":
            month_days = [first[2]]
        elif frequency == "yearly" and rule.get("byYearDay") is None:
            if rule.get("byWeekNo") is not None:
                by_day = [{"weekday": _weekday(start_day), "nth": None}]
            else:
                month_days = [first[2]]
                months = months if months is not None else [first[1]]
    return SimpleNamespace(
        frequency=frequency, interval=interval, wkst=wkst, by_day=by_day, month_days=month_days, months=months,
        year_days=rule.get("byYearDay"), week_nos=rule.get("byWeekNo"),
        hours=_sorted(rule.get("byHour")), minutes=_sorted(rule.get("byMinute")), seconds=_sorted(rule.get("bySecond")),
        set_positions=rule.get("bySetPosition"),
        # Where the nth weekday counts from: the month, or the year in a yearly rule that says no month
        nth_of_year=frequency == "yearly" and rule.get("byMonth") is None,
        start_day=start_day, first=first, week_start=start_day - ((_weekday(start_day) - wkst + 7) % 7),
        start_hour=in_day // HOUR, start_minute=in_day % HOUR // MINUTE, start_second=in_day % MINUTE // 1000, start_milli=in_day % 1000,
    )


def _day_matches(c, day):
    """Whether the day passes every part of the rule that is about days (each of them either gave the day or limits it: the result is the same)."""
    year, month, of_month = civil_from_days(day)
    if c.months is not None and month not in c.months:
        return False
    size = _size(year, month) if c.month_days is not None or c.by_day is not None else 0
    if c.month_days is not None and not any(d == of_month if d > 0 else size + 1 + d == of_month for d in c.month_days):
        return False
    wants_year = c.year_days is not None or (c.by_day is not None and c.nth_of_year)
    year_start = days_from_civil(year, 1, 1) if wants_year else 0
    of_year = day - year_start + 1
    year_size = days_from_civil(year + 1, 1, 1) - year_start if wants_year else 0
    if c.year_days is not None and not any(d == of_year if d > 0 else year_size + 1 + d == of_year for d in c.year_days):
        return False
    if c.week_nos is not None:
        week, weeks = _week_of(day, c.wkst)
        if not any(n == week if n > 0 else weeks + 1 + n == week for n in c.week_nos):
            return False
    if c.by_day is not None:
        weekday = _weekday(day)
        at, total = (of_year, year_size) if c.nth_of_year else (of_month, size)

        def is_day(n):
            if n["weekday"] != weekday:
                return False
            nth = n["nth"]
            if nth is None:
                return True
            return nth == (at - 1) // 7 + 1 if nth > 0 else nth == -((total - at) // 7 + 1)

        if not any(is_day(n) for n in c.by_day):
            return False
    return True


def _at_positions(walls, positions):
    """`walls` sorted; `positions`: the 1-based positions to keep, negative from the end."""
    if positions is None:
        return walls
    keep = {p - 1 if p > 0 else len(walls) + p for p in positions}
    return [wall for i, wall in enumerate(walls) if i in keep]


def _period(c, k):
    """One period of a rule: `(first, walls, next)`: the earliest time the period may have (`inf` after the year 9999), what the rule gives in it, in order, with `bySetPosition` applied, and where
    the walk goes next. The period `k` is `k * interval` periods after the one of the start; a sub-daily period that the limits of its day or hour leave empty skips to the first period after
    that day or hour, so that a rare limit does not cost a step for each second."""
    frequency, interval = c.frequency, c.interval
    if frequency in ("hourly", "minutely", "secondly"):
        unit = {"hourly": HOUR, "minutely": MINUTE, "secondly": 1000}[frequency]
        step = unit * interval
        start_of_unit = (c.start_day * DAY + c.start_hour * HOUR + c.start_minute * MINUTE + c.start_second * 1000) // unit * unit
        at = start_of_unit + k * step
        if at > _LAST:
            return math.inf, [], k + 1

        def jump(to):
            return at, [], max(k + 1, -((start_of_unit - to) // step))

        day = at // DAY
        if not _day_matches(c, day):
            return jump((day + 1) * DAY)
        in_day = at - day * DAY
        hour = in_day // HOUR
        minute = in_day % HOUR // MINUTE
        none = (at, [], k + 1)
        if c.hours is not None and hour not in c.hours:
            return none if frequency == "hourly" else jump(at - in_day % HOUR + HOUR)
        if frequency != "hourly" and c.minutes is not None and minute not in c.minutes:
            return none if frequency == "minutely" else jump(at - in_day % MINUTE + MINUTE)
        second = in_day % MINUTE // 1000
        if frequency == "secondly" and c.seconds is not None and second not in c.seconds:
            return none
        # What the period expands to: the minutes and seconds inside an hour, the seconds inside a minute, the second itself
        minutes = (c.minutes if c.minutes is not None else [c.start_minute]) if frequency == "hourly" else [0]
        seconds = [0] if frequency == "secondly" else [s for s in (c.seconds if c.seconds is not None else [c.start_second]) if s < 60]
        walls = [at + m * MINUTE + s * 1000 + c.start_milli for m in minutes for s in seconds]
        return at, _at_positions(walls, c.set_positions), k + 1

    if frequency == "daily":
        first = last = c.start_day + k * interval
    elif frequency == "weekly":
        first, last = c.week_start + 7 * interval * k, c.week_start + 7 * interval * k + 6
    elif frequency == "monthly":
        index = c.first[0] * 12 + c.first[1] - 1 + k * interval
        year, month = index // 12, index % 12 + 1
        if year > 10000:
            return math.inf, [], k + 1
        first = days_from_civil(year, month, 1)
        last = first + _size(year, month) - 1
    else:
        year = c.first[0] + k * interval
        if year > 10000:
            return math.inf, [], k + 1
        # The weeks of a year, when it is told by them, may begin in the year before and end in the year after
        if c.week_nos is not None:
            first, last = _week_year_start(year, c.wkst), _week_year_start(year + 1, c.wkst) - 1
        else:
            first, last = days_from_civil(year, 1, 1), days_from_civil(year + 1, 1, 1) - 1
    times = [h * HOUR + m * MINUTE + s * 1000 + c.start_milli
             for h in (c.hours if c.hours is not None else [c.start_hour])
             for m in (c.minutes if c.minutes is not None else [c.start_minute])
             for s in (c.seconds if c.seconds is not None else [c.start_second]) if s < 60]
    walls = [day * DAY + time for day in range(first, last + 1) if _day_matches(c, day) for time in times]
    return first * DAY, _at_positions(walls, c.set_positions), k + 1


def _first_period(c, start, from_):
    """The first period to look at: one before the one that has `from`, to be safe. The window only matters when it is known that the periods before it give nothing that counts (no `count`)."""
    if not math.isfinite(from_):
        return 0
    from_day = from_ // DAY
    year, month, _ = civil_from_days(from_day)
    periods = {
        "yearly": year - c.first[0],
        "monthly": (year - c.first[0]) * 12 + month - c.first[1],
        "weekly": (from_day - c.week_start) // 7,
        "daily": from_day - c.start_day,
        "hourly": (from_ - start) // HOUR,
        "minutely": (from_ - start) // MINUTE,
        "secondly": (from_ - start) // 1000,
    }[c.frequency]
    return max(0, periods // c.interval - 1)


def _walk(rule, start, from_, to, steps, exclusion=False):
    """The wall times a rule gives, in order, the start first and always, as RFC 5545 says (a rule that takes times out has no start of its own: only what it matches). `exclusion`: the rule is one
    of `excludedRecurrenceRules`."""
    why = Recurrence.check(rule)
    if why:
        raise StoreError("unsupportedFilter", f"recurrence rule: {why}")
    count = rule.get("count")
    until = math.inf if rule.get("until") is None else LocalDateTime.parse(rule["until"])
    bound = min(until, to)
    c = _compile(rule, start)

    produced = 0
    if not exclusion:
        if from_ <= start <= to and start <= until:
            yield start
        produced += 1
        if count is not None and produced >= count:
            return
    # Without a count, the periods before the window are not walked
    k = _first_period(c, start, from_) if count is None else 0
    looked = 0
    while True:
        if looked > steps:
            raise StoreError("tooManyOccurrences", "the rule has to be gone through for too long: give a narrower stretch")
        looked += 1
        first, walls, following = _period(c, k)
        if first > bound:
            if first > _LAST and bound == math.inf:
                raise StoreError("tooManyOccurrences", "the rule has no end before the year 9999: give a narrower stretch")
            return
        for wall in walls:
            if wall < start if exclusion else wall <= start:
                continue
            if wall > until or wall > to:
                return
            produced += 1
            if wall >= from_:
                yield wall
            if count is not None and produced >= count:
                return
        k = following


class Recurrence:
    DAYS = DAYS
    FREQUENCIES = FREQUENCIES

    # What one query may look at for one event before giving up with `tooManyOccurrences`: periods of a rule, not occurrences
    MAX_STEPS = 100000

    @staticmethod
    def check(rule):
        """Why it is not a rule this store understands, or `None` if it is one. `rule`: a `RecurrenceRule`."""
        if not isinstance(rule, dict):
            return "a recurrence rule is an object"
        if "@type" in rule and rule["@type"] != "RecurrenceRule":
            return "@type must be RecurrenceRule"
        frequency = rule.get("frequency")
        if not (isinstance(frequency, str) and frequency in FREQUENCIES):
            return f"frequency {json.dumps(frequency)} is not supported ({', '.join(FREQUENCIES)} are)"
        unknown = next((key for key in rule if key not in _KEYS), None)
        if unknown:
            return f"{unknown} is not supported in a {frequency} rule"
        if "interval" in rule and not (_whole(rule["interval"]) and rule["interval"] >= 1):
            return "interval must be a whole number from 1"
        if "count" in rule and not (_whole(rule["count"]) and rule["count"] >= 1):
            return "count must be a whole number from 1"
        if "until" in rule and LocalDateTime.parse(rule["until"]) is None:
            return "until must be a LocalDateTime"
        if "count" in rule and "until" in rule:
            return "count and until cannot both be there"
        if "rscale" in rule and rule["rscale"] != "gregorian":
            return f"rscale {json.dumps(rule['rscale'])} is not supported (gregorian is)"
        if "skip" in rule and rule["skip"] != "omit":
            return f"skip {json.dumps(rule['skip'])} is not supported (omit is)"
        if "firstDayOfWeek" in rule and not (isinstance(rule["firstDayOfWeek"], str) and rule["firstDayOfWeek"] in DAYS):
            return "firstDayOfWeek must be a day: mo, tu, we, th, fr, sa or su"
        if "byMonth" in rule:
            months = rule["byMonth"]
            if not (isinstance(months, list) and months and all(isinstance(m, str) and re.fullmatch(r"[1-9]|1[0-2]", m) for m in months)):
                return 'byMonth must be a list of months, "1" to "12"'
        for name, low, high, signed, what in _LISTS:
            if name not in rule:
                continue
            values = rule[name]
            if not (isinstance(values, list) and values and all(_whole(n) and (n != 0 and abs(n) <= high if signed else low <= n <= high) for n in values)):
                return f"{name} must be a list of {what}"
        if "byDay" in rule:
            by_day = rule["byDay"]
            if not (isinstance(by_day, list) and by_day and all(isinstance(n, dict) and isinstance(n.get("day"), str) and n["day"] in DAYS for n in by_day)):
                return "byDay must be a list of {day}, with the day mo, tu, we, th, fr, sa or su"
            nth = [n for n in by_day if "nthOfPeriod" in n]
            of_year = frequency == "yearly" and "byMonth" not in rule
            most = 53 if of_year else 5
            if any(not _whole(n["nthOfPeriod"]) or n["nthOfPeriod"] == 0 or abs(n["nthOfPeriod"]) > most for n in nth):
                return f"nthOfPeriod must be a whole number, 1 to {most} or -1 to -{most}"
            if nth and frequency not in ("monthly", "yearly"):
                return f"nthOfPeriod is not supported in a {frequency} rule"
            if nth and "byWeekNo" in rule:
                return "nthOfPeriod is not supported with byWeekNo"
        return None

    @staticmethod
    def is_recurring(event):
        """Whether it has more than one time: it has rules, or overrides that give other times."""
        return bool(event.get("recurrenceRules") or event.get("recurrenceOverrides"))

    @staticmethod
    def is_unbounded(event):
        """Whether some rule of it never ends (no `count` and no `until`), so that it has times as late as one wants."""
        return any(rule.get("count") is None and rule.get("until") is None for rule in event.get("recurrenceRules") or [])

    @staticmethod
    def ids(event, window=None, steps=MAX_STEPS):
        """The recurrence ids, in time order, each once, without the excluded ones. `event`: with a `start`. `window`: which times are wanted, as `{"from", "to"}` wall times in the zone of the event (a missing
        one is open). A time outside it that the rules give may be left out, but a key of `recurrenceOverrides` is always there, because an override may move it anywhere. `steps`: how many periods of a
        rule it may go through. Fails with `unsupportedFilter` for a rule that is not understood and `tooManyOccurrences` if the window is too open or too wide to be gone through."""
        window = window or {}
        from_, to = window.get("from", -math.inf), window.get("to", math.inf)
        start = LocalDateTime.parse(event.get("start"))
        if start is None:
            raise StoreError("invalidArguments", "the event has no readable start")
        excluded, given = set(), set()
        for key, patch in (event.get("recurrenceOverrides") or {}).items():
            wall = LocalDateTime.parse(key)
            if wall is not None:
                (excluded if isinstance(patch, dict) and patch.get("excluded") is True else given).add(wall)
        rules = event.get("recurrenceRules") or []
        for rule in event.get("excludedRecurrenceRules") or []:
            excluded.update(_walk(rule, start, from_, to, steps, True))
        times = set(given)
        if not rules and from_ <= start <= to:
            times.add(start)
        for rule in rules:
            times.update(_walk(rule, start, from_, to, steps))
        return [LocalDateTime.format(wall) for wall in sorted(times - excluded)]
