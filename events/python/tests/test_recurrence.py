import re

import pytest

from pimpinela_core.errors import StoreError

from pimpinela_events.local_date_time import LocalDateTime
from pimpinela_events.occurrence import Occurrence
from pimpinela_events.recurrence import Recurrence


def wall(text):
    return LocalDateTime.parse(text)


def event(start, rule, **more):
    return {"id": "e", "uid": "e@example.org", "start": start, "timeZone": "Europe/Madrid", "duration": "PT1H", "recurrenceRules": [{"@type": "RecurrenceRule", **rule}], **more}


def day(text):
    return text[:10]


def days(e, window=None):
    return [day(t) for t in Recurrence.ids(e, window)]


def test_check_what_is_understood_and_why_the_rest_is_not():
    assert Recurrence.check({"frequency": "weekly", "count": 5}) is None
    assert Recurrence.check({"@type": "RecurrenceRule", "frequency": "monthly", "byDay": [{"day": "mo", "nthOfPeriod": -1}], "until": "2027-01-01T00:00:00"}) is None
    assert Recurrence.check({"frequency": "yearly", "byMonth": ["12"], "byDay": [{"day": "su", "nthOfPeriod": 1}]}) is None
    for rule in [{"frequency": "hourly"}, {"frequency": "secondly", "byHour": [9], "bySecond": [0, 60]}, {"frequency": "monthly", "byDay": [{"day": "mo"}], "bySetPosition": [-1]},
                 {"frequency": "yearly", "byYearDay": [100, -1], "byWeekNo": [20, -1], "byDay": [{"day": "mo"}]}, {"frequency": "yearly", "byDay": [{"day": "mo", "nthOfPeriod": 20}]},
                 {"frequency": "weekly", "byMonthDay": [1], "firstDayOfWeek": "su"}]:
        assert Recurrence.check(rule) is None, str(rule)
    refused = {
        'frequency "fortnightly" is not supported (yearly, monthly, weekly, daily, hourly, minutely, secondly are)': {"frequency": "fortnightly"},
        "byEaster is not supported in a monthly rule": {"frequency": "monthly", "byEaster": [0]},
        "bySetPosition must be a list of positions, 1 to 366 or -1 to -366": {"frequency": "monthly", "bySetPosition": [0]},
        "byHour must be a list of hours, 0 to 23": {"frequency": "daily", "byHour": [24]},
        "byMinute must be a list of minutes, 0 to 59": {"frequency": "daily", "byMinute": []},
        "bySecond must be a list of seconds, 0 to 60": {"frequency": "daily", "bySecond": [61]},
        "byYearDay must be a list of days, 1 to 366 or -1 to -366": {"frequency": "yearly", "byYearDay": [367]},
        "byWeekNo must be a list of weeks, 1 to 53 or -1 to -53": {"frequency": "yearly", "byWeekNo": [0]},
        "byMonthDay must be a list of days, 1 to 31 or -1 to -31": {"frequency": "weekly", "byMonthDay": [32]},
        "count and until cannot both be there": {"frequency": "daily", "count": 2, "until": "2027-01-01T00:00:00"},
        'rscale "hebrew" is not supported (gregorian is)': {"frequency": "daily", "rscale": "hebrew"},
        'skip "forward" is not supported (omit is)': {"frequency": "monthly", "skip": "forward"},
        "nthOfPeriod is not supported in a weekly rule": {"frequency": "weekly", "byDay": [{"day": "mo", "nthOfPeriod": 1}]},
        "nthOfPeriod is not supported in a hourly rule": {"frequency": "hourly", "byDay": [{"day": "mo", "nthOfPeriod": 1}]},
        "nthOfPeriod is not supported with byWeekNo": {"frequency": "yearly", "byWeekNo": [1], "byDay": [{"day": "mo", "nthOfPeriod": 1}]},
        "nthOfPeriod must be a whole number, 1 to 5 or -1 to -5": {"frequency": "monthly", "byDay": [{"day": "mo", "nthOfPeriod": 6}]},
        "nthOfPeriod must be a whole number, 1 to 53 or -1 to -53": {"frequency": "yearly", "byDay": [{"day": "mo", "nthOfPeriod": 54}]},
        "interval must be a whole number from 1": {"frequency": "daily", "interval": 0},
        "count must be a whole number from 1": {"frequency": "daily", "count": 1.5},
        "until must be a LocalDateTime": {"frequency": "daily", "until": "2027-01-01"},
        'byMonth must be a list of months, "1" to "12"': {"frequency": "yearly", "byMonth": ["6L"]},
        "byDay must be a list of {day}, with the day mo, tu, we, th, fr, sa or su": {"frequency": "weekly", "byDay": ["mo"]},
        "firstDayOfWeek must be a day: mo, tu, we, th, fr, sa or su": {"frequency": "weekly", "firstDayOfWeek": "xx"},
        "@type must be RecurrenceRule": {"@type": "Other", "frequency": "daily"},
    }
    for why, rule in refused.items():
        assert Recurrence.check(rule) == why
    assert "object" in Recurrence.check(None)
    assert "object" in Recurrence.check([])
    # a boolean is not a whole number, and a number that is written with a point is not one either
    assert Recurrence.check({"frequency": "daily", "interval": True}) == "interval must be a whole number from 1"
    assert Recurrence.check({"frequency": "daily", "interval": 2.0}) == "interval must be a whole number from 1"


def test_ids_weekly_with_a_count_the_start_is_the_first_one_and_an_excluded_one_still_counts():
    swim = event("2026-11-30T18:00:00", {"frequency": "weekly", "count": 5}, recurrenceOverrides={"2026-12-14T18:00:00": {"excluded": True}})
    assert Recurrence.ids(swim) == ["2026-11-30T18:00:00", "2026-12-07T18:00:00", "2026-12-21T18:00:00", "2026-12-28T18:00:00"]


def test_ids_a_window_leaves_out_what_is_before_and_after_it_without_changing_what_a_count_means():
    daily = event("2026-01-01T09:00:00", {"frequency": "daily"})
    assert days(daily, {"from": wall("2026-12-30T00:00:00"), "to": wall("2027-01-02T10:00:00")}) == ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]
    counted = event("2026-01-01T09:00:00", {"frequency": "daily", "count": 10})
    assert days(counted, {"from": wall("2026-01-09T00:00:00")}) == ["2026-01-09", "2026-01-10"]
    assert days(counted, {"to": wall("2026-01-03T10:00:00")}) == ["2026-01-01", "2026-01-02", "2026-01-03"]


def test_ids_an_unbounded_rule_with_an_open_window_is_refused_and_so_is_a_rule_that_is_not_understood():
    with pytest.raises(StoreError) as error:
        Recurrence.ids(event("2026-01-01T09:00:00", {"frequency": "daily"}))
    assert error.value.type == "tooManyOccurrences"
    with pytest.raises(StoreError) as error:
        Recurrence.ids(event("2026-01-01T09:00:00", {"frequency": "daily", "rscale": "hebrew"}))
    assert error.value.type == "unsupportedFilter" and "hebrew" in str(error.value)
    with pytest.raises(StoreError) as error:
        Recurrence.ids(event("2026-01-01T09:00:00", {"frequency": "secondly"}))
    assert error.value.type == "tooManyOccurrences"
    with pytest.raises(StoreError) as error:
        Recurrence.ids(event("2026-01-01T09:00:00", {"frequency": "yearly"}))
    assert error.value.type == "tooManyOccurrences", "no end before the year 9999"
    with pytest.raises(StoreError) as error:
        Recurrence.ids({"id": "x", "start": "tomorrow"})
    assert error.value.type == "invalidArguments"


def test_ids_interval_and_until_included():
    e = event("2026-12-01T09:00:00", {"frequency": "daily", "interval": 3, "until": "2026-12-10T09:00:00"})
    assert days(e) == ["2026-12-01", "2026-12-04", "2026-12-07", "2026-12-10"]
    assert days(event("2026-12-01T09:00:00", {"frequency": "daily", "interval": 3, "until": "2026-12-10T08:59:59"})) == ["2026-12-01", "2026-12-04", "2026-12-07"]


def test_ids_weekly_with_days_of_the_week_every_other_week_with_its_first_day_of_the_week():
    # 2026-12-02 is a Wednesday
    mwf = event("2026-12-02T09:00:00", {"frequency": "weekly", "byDay": [{"day": "fr"}, {"day": "we"}, {"day": "mo"}], "count": 6})
    assert days(mwf) == ["2026-12-02", "2026-12-04", "2026-12-07", "2026-12-09", "2026-12-11", "2026-12-14"]
    other = event("2026-12-02T09:00:00", {"frequency": "weekly", "interval": 2, "byDay": [{"day": "we"}, {"day": "su"}], "count": 4})
    assert days(other) == ["2026-12-02", "2026-12-06", "2026-12-16", "2026-12-20"]
    # with Sunday as the first day, the Sunday that comes after the Wednesday is in the next week, which is skipped
    sunday = event("2026-12-02T09:00:00", {"frequency": "weekly", "interval": 2, "firstDayOfWeek": "su", "byDay": [{"day": "we"}, {"day": "su"}], "count": 4})
    assert days(sunday) == ["2026-12-02", "2026-12-13", "2026-12-16", "2026-12-27"]


def test_ids_monthly_on_a_day_on_the_last_day_on_the_nth_weekday_and_a_day_that_some_months_do_not_have():
    assert days(event("2026-01-31T09:00:00", {"frequency": "monthly", "count": 4})) == ["2026-01-31", "2026-03-31", "2026-05-31", "2026-07-31"]
    assert days(event("2026-01-15T09:00:00", {"frequency": "monthly", "byMonthDay": [-1], "count": 4})) == ["2026-01-15", "2026-01-31", "2026-02-28", "2026-03-31"]
    # the second Tuesday and the last Friday
    assert days(event("2026-12-08T09:00:00", {"frequency": "monthly", "byDay": [{"day": "tu", "nthOfPeriod": 2}], "count": 3})) == ["2026-12-08", "2027-01-12", "2027-02-09"]
    assert days(event("2026-12-25T09:00:00", {"frequency": "monthly", "byDay": [{"day": "fr", "nthOfPeriod": -1}], "count": 3})) == ["2026-12-25", "2027-01-29", "2027-02-26"]
    # every Monday of the month, only those that are the 1st to the 7th
    assert days(event("2026-12-07T09:00:00", {"frequency": "monthly", "byDay": [{"day": "mo"}], "byMonthDay": [1, 2, 3, 4, 5, 6, 7], "count": 3})) == ["2026-12-07", "2027-01-04", "2027-02-01"]
    assert days(event("2026-12-07T09:00:00", {"frequency": "monthly", "interval": 5, "count": 3})) == ["2026-12-07", "2027-05-07", "2027-10-07"]


def test_ids_yearly_on_the_day_of_the_start_on_some_months_and_on_the_nth_weekday_of_a_month():
    assert days(event("2024-02-29T09:00:00", {"frequency": "yearly", "count": 3})) == ["2024-02-29", "2028-02-29", "2032-02-29"]
    assert days(event("2026-03-10T09:00:00", {"frequency": "yearly", "byMonth": ["3", "9"], "count": 4})) == ["2026-03-10", "2026-09-10", "2027-03-10", "2027-09-10"]
    assert days(event("2026-11-26T09:00:00", {"frequency": "yearly", "byMonth": ["11"], "byDay": [{"day": "th", "nthOfPeriod": 4}], "count": 3})) == ["2026-11-26", "2027-11-25", "2028-11-23"]


def test_ids_daily_with_limits_days_of_the_week_of_the_month_months():
    assert days(event("2026-12-04T09:00:00", {"frequency": "daily", "byDay": [{"day": "fr"}, {"day": "mo"}], "count": 4})) == ["2026-12-04", "2026-12-07", "2026-12-11", "2026-12-14"]
    assert days(event("2026-12-01T09:00:00", {"frequency": "daily", "byMonthDay": [1, -1], "until": "2027-02-28T09:00:00"})) == ["2026-12-01", "2026-12-31", "2027-01-01", "2027-01-31", "2027-02-01", "2027-02-28"]
    assert days(event("2026-12-30T09:00:00", {"frequency": "daily", "byMonth": ["1"], "count": 3})) == ["2026-12-30", "2027-01-01", "2027-01-02"]


def test_ids_the_hour_stays_the_same_across_a_clock_change_because_the_times_are_wall_times():
    e = event("2026-10-24T18:00:00", {"frequency": "daily", "count": 3})
    assert Recurrence.ids(e) == ["2026-10-24T18:00:00", "2026-10-25T18:00:00", "2026-10-26T18:00:00"]


def test_ids_excluded_recurrence_rules_take_times_out_and_a_key_of_the_overrides_that_the_rules_do_not_give_adds_one():
    e = event("2026-12-01T09:00:00", {"frequency": "daily", "count": 6},
              excludedRecurrenceRules=[{"frequency": "weekly", "byDay": [{"day": "sa"}, {"day": "su"}]}],
              recurrenceOverrides={"2026-12-20T10:30:00": {"title": "Extra"}, "2026-12-03T09:00:00": {"excluded": True}})
    assert Recurrence.ids(e, {"to": wall("2026-12-31T00:00:00")}) == ["2026-12-01T09:00:00", "2026-12-02T09:00:00", "2026-12-04T09:00:00", "2026-12-20T10:30:00"]


def test_ids_with_no_rules_the_start_is_the_only_time_and_the_overrides_add_the_others():
    e = {"id": "e", "start": "2026-12-01T09:00:00", "recurrenceOverrides": {"2026-12-10T09:00:00": {}}}
    assert Recurrence.is_recurring(e) is True
    assert Recurrence.ids(e) == ["2026-12-01T09:00:00", "2026-12-10T09:00:00"]
    assert Recurrence.is_recurring({"id": "x", "start": "2026-12-01T09:00:00"}) is False
    assert Recurrence.is_unbounded(e) is False
    assert Recurrence.is_unbounded(event("2026-12-01T09:00:00", {"frequency": "daily"})) is True
    assert Recurrence.is_unbounded(event("2026-12-01T09:00:00", {"frequency": "daily", "count": 2})) is False


# ------------------------------------------------------------------------------------------------------------------------------------------------------ RFC 5545 3.8.5.3

def rrule(text):
    """The text of an RRULE as the object of a RecurrenceRule, with UNTIL as the wall time it says (the examples of the RFC give it in UTC, and every end here is a day or so after the last time)."""
    rule = {}
    for name, value in (part.split("=") for part in text.split(";")):
        if name == "FREQ":
            rule["frequency"] = value.lower()
        elif name in ("INTERVAL", "COUNT"):
            rule[name.lower()] = int(value)
        elif name == "UNTIL":
            time = re.sub(r"(..)(..)(..)", r"\1:\2:\3", (value[9:15] or "000000"))
            rule["until"] = LocalDateTime.format(wall(f"{value[:4]}-{value[4:6]}-{value[6:8]}T{time}"))
        elif name == "BYMONTH":
            rule["byMonth"] = value.split(",")
        elif name == "BYDAY":
            rule["byDay"] = [{"day": d[-2:].lower(), **({"nthOfPeriod": int(d[:-2])} if len(d) > 2 else {})} for d in value.split(",")]
        elif name == "WKST":
            rule["firstDayOfWeek"] = value.lower()
        else:
            rule[{"BYMONTHDAY": "byMonthDay", "BYYEARDAY": "byYearDay", "BYWEEKNO": "byWeekNo", "BYHOUR": "byHour", "BYMINUTE": "byMinute", "BYSECOND": "bySecond",
                  "BYSETPOS": "bySetPosition"}[name]] = [int(n) for n in value.split(",")]
    return rule


def times(start, text, window=None, **more):
    """The times of `DTSTART` with `RRULE`, as `1997-09-02T09:00:00`, in a window written as texts."""
    window = window or {}
    given = {key: wall(value) for key, value in window.items()}
    return Recurrence.ids({"id": "e", "start": start, "timeZone": "America/New_York", "recurrenceRules": [rrule(text)], **more}, given)


def dates(start, text, window=None):
    """The dates of the same (the hour is the one of the start)."""
    return [day(t) for t in times(start, text, window)]


def test_rfc_5545_daily_with_a_count_an_end_an_interval_and_a_month():
    assert dates("1997-09-02T09:00:00", "FREQ=DAILY;COUNT=10") == ["1997-09-02", "1997-09-03", "1997-09-04", "1997-09-05", "1997-09-06", "1997-09-07", "1997-09-08", "1997-09-09", "1997-09-10", "1997-09-11"]
    until = dates("1997-09-02T09:00:00", "FREQ=DAILY;UNTIL=19971224T000000Z")
    assert [len(until), until[0], until[-1]] == [113, "1997-09-02", "1997-12-23"]
    assert dates("1997-09-02T09:00:00", "FREQ=DAILY;INTERVAL=2", {"to": "1997-09-12T23:59:59"}) == ["1997-09-02", "1997-09-04", "1997-09-06", "1997-09-08", "1997-09-10", "1997-09-12"]
    assert dates("1997-09-02T09:00:00", "FREQ=DAILY;INTERVAL=10;COUNT=5") == ["1997-09-02", "1997-09-12", "1997-09-22", "1997-10-02", "1997-10-12"]
    # every day in January for three years, said as daily with a month and as yearly with a month and all the days of the week
    january = dates("1998-01-01T09:00:00", "FREQ=YEARLY;UNTIL=20000131T140000Z;BYMONTH=1;BYDAY=SU,MO,TU,WE,TH,FR,SA")
    assert len(january) == 93
    assert dates("1998-01-01T09:00:00", "FREQ=DAILY;UNTIL=20000131T140000Z;BYMONTH=1") == january
    assert [january[0], january[30], january[31], january[-1]] == ["1998-01-01", "1998-01-31", "1999-01-01", "2000-01-31"]


def test_rfc_5545_weekly_with_days_of_the_week_and_a_week_start():
    assert dates("1997-09-02T09:00:00", "FREQ=WEEKLY;COUNT=10") == ["1997-09-02", "1997-09-09", "1997-09-16", "1997-09-23", "1997-09-30", "1997-10-07", "1997-10-14", "1997-10-21", "1997-10-28", "1997-11-04"]
    until = dates("1997-09-02T09:00:00", "FREQ=WEEKLY;UNTIL=19971224T000000Z")
    assert [len(until), until[-1]] == [17, "1997-12-23"]
    assert dates("1997-09-02T09:00:00", "FREQ=WEEKLY;INTERVAL=2;WKST=SU", {"to": "1998-01-31T00:00:00"}) == [
        "1997-09-02", "1997-09-16", "1997-09-30", "1997-10-14", "1997-10-28", "1997-11-11", "1997-11-25", "1997-12-09", "1997-12-23", "1998-01-06", "1998-01-20"]
    tuesdays = ["1997-09-02", "1997-09-04", "1997-09-09", "1997-09-11", "1997-09-16", "1997-09-18", "1997-09-23", "1997-09-25", "1997-09-30", "1997-10-02"]
    assert dates("1997-09-02T09:00:00", "FREQ=WEEKLY;UNTIL=19971007T000000Z;WKST=SU;BYDAY=TU,TH") == tuesdays
    assert dates("1997-09-02T09:00:00", "FREQ=WEEKLY;COUNT=10;WKST=SU;BYDAY=TU,TH") == tuesdays
    assert dates("1997-09-01T09:00:00", "FREQ=WEEKLY;INTERVAL=2;UNTIL=19971224T000000Z;WKST=SU;BYDAY=MO,WE,FR") == [
        "1997-09-01", "1997-09-03", "1997-09-05", "1997-09-15", "1997-09-17", "1997-09-19", "1997-09-29", "1997-10-01", "1997-10-03", "1997-10-13", "1997-10-15", "1997-10-17", "1997-10-27",
        "1997-10-29", "1997-10-31", "1997-11-10", "1997-11-12", "1997-11-14", "1997-11-24", "1997-11-26", "1997-11-28", "1997-12-08", "1997-12-10", "1997-12-12", "1997-12-22"]
    assert dates("1997-09-02T09:00:00", "FREQ=WEEKLY;INTERVAL=2;COUNT=8;WKST=SU;BYDAY=TU,TH") == ["1997-09-02", "1997-09-04", "1997-09-16", "1997-09-18", "1997-09-30", "1997-10-02", "1997-10-14", "1997-10-16"]
    # the week start changes which days are in the same week
    assert dates("1997-08-05T09:00:00", "FREQ=WEEKLY;INTERVAL=2;COUNT=4;WKST=MO;BYDAY=TU,SU") == ["1997-08-05", "1997-08-10", "1997-08-19", "1997-08-24"]
    assert dates("1997-08-05T09:00:00", "FREQ=WEEKLY;INTERVAL=2;COUNT=4;WKST=SU;BYDAY=TU,SU") == ["1997-08-05", "1997-08-17", "1997-08-19", "1997-08-31"]


def test_rfc_5545_monthly():
    assert dates("1997-09-05T09:00:00", "FREQ=MONTHLY;COUNT=10;BYDAY=1FR") == ["1997-09-05", "1997-10-03", "1997-11-07", "1997-12-05", "1998-01-02", "1998-02-06", "1998-03-06", "1998-04-03", "1998-05-01", "1998-06-05"]
    assert dates("1997-09-05T09:00:00", "FREQ=MONTHLY;UNTIL=19971224T000000Z;BYDAY=1FR") == ["1997-09-05", "1997-10-03", "1997-11-07", "1997-12-05"]
    assert dates("1997-09-07T09:00:00", "FREQ=MONTHLY;INTERVAL=2;COUNT=10;BYDAY=1SU,-1SU") == [
        "1997-09-07", "1997-09-28", "1997-11-02", "1997-11-30", "1998-01-04", "1998-01-25", "1998-03-01", "1998-03-29", "1998-05-03", "1998-05-31"]
    assert dates("1997-09-22T09:00:00", "FREQ=MONTHLY;COUNT=6;BYDAY=-2MO") == ["1997-09-22", "1997-10-20", "1997-11-17", "1997-12-22", "1998-01-19", "1998-02-16"]
    assert dates("1997-09-28T09:00:00", "FREQ=MONTHLY;BYMONTHDAY=-3", {"to": "1998-06-30T23:59:59"}) == [
        "1997-09-28", "1997-10-29", "1997-11-28", "1997-12-29", "1998-01-29", "1998-02-26", "1998-03-29", "1998-04-28", "1998-05-29", "1998-06-28"]
    assert dates("1997-09-02T09:00:00", "FREQ=MONTHLY;COUNT=10;BYMONTHDAY=2,15") == ["1997-09-02", "1997-09-15", "1997-10-02", "1997-10-15", "1997-11-02", "1997-11-15", "1997-12-02", "1997-12-15", "1998-01-02", "1998-01-15"]
    assert dates("1997-09-30T09:00:00", "FREQ=MONTHLY;COUNT=10;BYMONTHDAY=1,-1") == ["1997-09-30", "1997-10-01", "1997-10-31", "1997-11-01", "1997-11-30", "1997-12-01", "1997-12-31", "1998-01-01", "1998-01-31", "1998-02-01"]
    assert dates("1997-09-10T09:00:00", "FREQ=MONTHLY;INTERVAL=18;COUNT=10;BYMONTHDAY=10,11,12,13,14,15") == [
        "1997-09-10", "1997-09-11", "1997-09-12", "1997-09-13", "1997-09-14", "1997-09-15", "1999-03-10", "1999-03-11", "1999-03-12", "1999-03-13"]
    assert dates("1997-09-02T09:00:00", "FREQ=MONTHLY;INTERVAL=2;BYDAY=TU", {"to": "1998-03-31T23:59:59"}) == [
        "1997-09-02", "1997-09-09", "1997-09-16", "1997-09-23", "1997-09-30", "1997-11-04", "1997-11-11", "1997-11-18", "1997-11-25", "1998-01-06", "1998-01-13", "1998-01-20", "1998-01-27",
        "1998-03-03", "1998-03-10", "1998-03-17", "1998-03-24", "1998-03-31"]
    # the 31st that some months do not have, and the 30th that February does not
    assert dates("2007-01-15T09:00:00", "FREQ=MONTHLY;BYMONTHDAY=15,30;COUNT=5") == ["2007-01-15", "2007-01-30", "2007-02-15", "2007-03-15", "2007-03-30"]
    # the Friday the 13th, which the start (a Tuesday) is not, so that it is only the first time; excluded as the RFC does with an EXDATE
    unlucky = {"recurrenceOverrides": {"1997-09-02T09:00:00": {"excluded": True}}}
    assert [day(t) for t in times("1997-09-02T09:00:00", "FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13", {"to": "2000-12-31T00:00:00"}, **unlucky)] == ["1998-02-13", "1998-03-13", "1998-11-13", "1999-08-13", "2000-10-13"]
    assert dates("1997-09-13T09:00:00", "FREQ=MONTHLY;BYDAY=SA;BYMONTHDAY=7,8,9,10,11,12,13;COUNT=10") == [
        "1997-09-13", "1997-10-11", "1997-11-08", "1997-12-13", "1998-01-10", "1998-02-07", "1998-03-07", "1998-04-11", "1998-05-09", "1998-06-13"]


def test_rfc_5545_yearly():
    assert dates("1997-06-10T09:00:00", "FREQ=YEARLY;COUNT=10;BYMONTH=6,7") == ["1997-06-10", "1997-07-10", "1998-06-10", "1998-07-10", "1999-06-10", "1999-07-10", "2000-06-10", "2000-07-10", "2001-06-10", "2001-07-10"]
    assert dates("1997-03-10T09:00:00", "FREQ=YEARLY;INTERVAL=2;COUNT=10;BYMONTH=1,2,3") == [
        "1997-03-10", "1999-01-10", "1999-02-10", "1999-03-10", "2001-01-10", "2001-02-10", "2001-03-10", "2003-01-10", "2003-02-10", "2003-03-10"]
    assert dates("1997-01-01T09:00:00", "FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,200") == [
        "1997-01-01", "1997-04-10", "1997-07-19", "2000-01-01", "2000-04-09", "2000-07-18", "2003-01-01", "2003-04-10", "2003-07-19", "2006-01-01"]
    assert dates("1997-05-19T09:00:00", "FREQ=YEARLY;BYDAY=20MO", {"to": "1999-12-31T00:00:00"}) == ["1997-05-19", "1998-05-18", "1999-05-17"]
    assert dates("1997-05-12T09:00:00", "FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO", {"to": "1999-12-31T00:00:00"}) == ["1997-05-12", "1998-05-11", "1999-05-17"]
    assert dates("1997-03-13T09:00:00", "FREQ=YEARLY;BYMONTH=3;BYDAY=TH", {"to": "1999-03-31T23:59:59"}) == [
        "1997-03-13", "1997-03-20", "1997-03-27", "1998-03-05", "1998-03-12", "1998-03-19", "1998-03-26", "1999-03-04", "1999-03-11", "1999-03-18", "1999-03-25"]
    assert dates("1997-06-05T09:00:00", "FREQ=YEARLY;BYDAY=TH;BYMONTH=6,7,8", {"to": "1998-07-05T00:00:00"}) == [
        "1997-06-05", "1997-06-12", "1997-06-19", "1997-06-26", "1997-07-03", "1997-07-10", "1997-07-17", "1997-07-24", "1997-07-31", "1997-08-07", "1997-08-14", "1997-08-21", "1997-08-28",
        "1998-06-04", "1998-06-11", "1998-06-18", "1998-06-25", "1998-07-02"]
    # the Tuesday after the first Monday of November
    assert dates("1996-11-05T09:00:00", "FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8", {"to": "2004-12-31T00:00:00"}) == ["1996-11-05", "2000-11-07", "2004-11-02"]


def test_rfc_5545_bysetpos_picks_from_the_set_that_each_period_gives():
    # the third of the Tuesdays, Wednesdays and Thursdays of the month
    assert dates("1997-09-04T09:00:00", "FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3") == ["1997-09-04", "1997-10-07", "1997-11-06"]
    # the second to last weekday of the month
    assert dates("1997-09-29T09:00:00", "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-2", {"to": "1998-03-31T23:59:59"}) == ["1997-09-29", "1997-10-30", "1997-11-27", "1997-12-30", "1998-01-29", "1998-02-26", "1998-03-30"]
    # the positions are of the whole set of the period, also what comes before the start; and a position that is not there gives nothing
    assert dates("2026-12-15T09:00:00", "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1,-1;COUNT=4") == ["2026-12-15", "2026-12-31", "2027-01-01", "2027-01-29"]
    # December 2026 has no fifth Monday, nor have the months after it until March: the start is the only one of December
    assert dates("2026-12-01T09:00:00", "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=5;COUNT=3") == ["2026-12-01", "2027-03-29", "2027-05-31"]
    # the last working day of the year; a week's last day with a week that starts on Sunday
    assert dates("2026-12-31T09:00:00", "FREQ=YEARLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3") == ["2026-12-31", "2027-12-31", "2028-12-29"]
    assert dates("2026-12-02T09:00:00", "FREQ=WEEKLY;BYDAY=MO,WE,FR;BYSETPOS=-1;WKST=SU;COUNT=3") == ["2026-12-02", "2026-12-04", "2026-12-11"]


def test_rfc_5545_hourly_minutely_and_secondly_and_the_parts_that_make_a_day_have_more_times():
    def at(start, text, window=None):
        return [t[:16].replace("T", " ") for t in times(start, text, window)]

    assert at("1997-09-02T09:00:00", "FREQ=HOURLY;INTERVAL=3;UNTIL=19970902T170000") == ["1997-09-02 09:00", "1997-09-02 12:00", "1997-09-02 15:00"]
    assert at("1997-09-02T09:00:00", "FREQ=MINUTELY;INTERVAL=15;COUNT=6") == ["1997-09-02 09:00", "1997-09-02 09:15", "1997-09-02 09:30", "1997-09-02 09:45", "1997-09-02 10:00", "1997-09-02 10:15"]
    assert at("1997-09-02T09:00:00", "FREQ=MINUTELY;INTERVAL=90;COUNT=4") == ["1997-09-02 09:00", "1997-09-02 10:30", "1997-09-02 12:00", "1997-09-02 13:30"]
    every20 = [f"{d} {h:02d}:{m}" for d in ("1997-09-02", "1997-09-03") for h in range(9, 17) for m in ("00", "20", "40")]
    assert at("1997-09-02T09:00:00", "FREQ=DAILY;BYHOUR=9,10,11,12,13,14,15,16;BYMINUTE=0,20,40", {"to": "1997-09-03T23:59:59"}) == every20
    assert at("1997-09-02T09:00:00", "FREQ=MINUTELY;INTERVAL=20;BYHOUR=9,10,11,12,13,14,15,16", {"to": "1997-09-03T23:59:59"}) == every20
    # the parts that are not there come from the start, down to the second
    assert times("2026-12-01T09:15:30", "FREQ=DAILY;BYHOUR=9,17;COUNT=4") == ["2026-12-01T09:15:30", "2026-12-01T17:15:30", "2026-12-02T09:15:30", "2026-12-02T17:15:30"]
    assert times("2026-12-01T09:15:30", "FREQ=HOURLY;BYMINUTE=0,45;COUNT=4") == ["2026-12-01T09:15:30", "2026-12-01T09:45:30", "2026-12-01T10:00:30", "2026-12-01T10:45:30"]
    assert times("2026-12-01T09:00:00", "FREQ=MINUTELY;BYSECOND=0,30,60;COUNT=5") == ["2026-12-01T09:00:00", "2026-12-01T09:00:30", "2026-12-01T09:01:00", "2026-12-01T09:01:30", "2026-12-01T09:02:00"]
    assert times("2026-12-31T23:59:58", "FREQ=SECONDLY;INTERVAL=2;COUNT=3") == ["2026-12-31T23:59:58", "2027-01-01T00:00:00", "2027-01-01T00:00:02"]
    assert times("2026-12-31T22:30:00", "FREQ=HOURLY;INTERVAL=25;COUNT=3") == ["2026-12-31T22:30:00", "2027-01-01T23:30:00", "2027-01-03T00:30:00"]
    # the limits of a short frequency: days of the week, the minute of an hour, the second
    assert times("2026-12-04T23:00:00", "FREQ=HOURLY;INTERVAL=2;BYDAY=MO;COUNT=4") == ["2026-12-04T23:00:00", "2026-12-07T01:00:00", "2026-12-07T03:00:00", "2026-12-07T05:00:00"]
    assert times("2026-12-01T09:00:00", "FREQ=SECONDLY;BYMINUTE=2;BYSECOND=5,6;COUNT=4") == ["2026-12-01T09:00:00", "2026-12-01T09:02:05", "2026-12-01T09:02:06", "2026-12-01T10:02:05"]
    # a rare limit does not need a step for each of the seconds that it lets out
    assert times("2026-12-01T09:00:00", "FREQ=SECONDLY;BYMONTH=3;BYMONTHDAY=1;BYHOUR=2;BYMINUTE=3;BYSECOND=4;COUNT=2") == ["2026-12-01T09:00:00", "2027-03-01T02:03:04"]
    # fractions of a second of the start stay
    assert times("2026-12-01T09:00:00.5", "FREQ=MINUTELY;COUNT=2") == ["2026-12-01T09:00:00.5", "2026-12-01T09:01:00.5"]


def test_rfc_5545_the_weeks_of_the_year_which_may_start_in_the_year_before_a_day_that_a_month_does_not_have_is_skipped():
    # 2026 has 53 weeks; its first one starts on the 29th of December 2025
    assert dates("2025-12-29T09:00:00", "FREQ=YEARLY;BYWEEKNO=1;BYDAY=MO;COUNT=3") == ["2025-12-29", "2027-01-04", "2028-01-03"]
    assert dates("2020-12-28T09:00:00", "FREQ=YEARLY;BYWEEKNO=53;BYDAY=MO;COUNT=3") == ["2020-12-28", "2026-12-28", "2032-12-27"]
    assert dates("2020-12-28T09:00:00", "FREQ=YEARLY;BYWEEKNO=-1;BYDAY=MO;COUNT=4") == ["2020-12-28", "2021-12-27", "2022-12-26", "2023-12-25"]
    # the week number alone gives the weekday of the start; the week start decides what is the first week
    assert dates("2027-01-03T09:00:00", "FREQ=YEARLY;BYWEEKNO=1;COUNT=3;WKST=SU") == ["2027-01-03", "2028-01-02", "2028-12-31"], "the first week of 2029 starts on a Sunday, the 31st of December 2028"
    assert dates("2027-01-03T09:00:00", "FREQ=YEARLY;BYWEEKNO=1;COUNT=3") == ["2027-01-03", "2027-01-10", "2028-01-09"]
    assert dates("2026-02-28T09:00:00", "FREQ=MONTHLY;BYMONTHDAY=29,30,31;COUNT=5") == ["2026-02-28", "2026-03-29", "2026-03-30", "2026-03-31", "2026-04-29"]
    assert dates("2026-12-31T09:00:00", "FREQ=YEARLY;BYYEARDAY=-1,1;COUNT=4") == ["2026-12-31", "2027-01-01", "2027-12-31", "2028-01-01"]
    assert dates("2024-01-01T09:00:00", "FREQ=YEARLY;BYYEARDAY=366;COUNT=2") == ["2024-01-01", "2024-12-31"], "the 366th day is only in leap years: the next is 2028"
    assert dates("2026-12-01T09:00:00", "FREQ=YEARLY;BYDAY=-1SU;COUNT=3") == ["2026-12-01", "2026-12-27", "2027-12-26"]
    # parts that RFC 5545 only allows in a yearly rule limit in the others
    assert dates("2026-12-01T09:00:00", "FREQ=DAILY;BYWEEKNO=50,51;BYDAY=MO;COUNT=3") == sorted(["2026-12-01", "2026-12-14", "2026-12-07"])


def test_ids_a_window_gives_what_the_whole_rule_gives_inside_it_whatever_the_frequency_for_rules_with_a_count_too():
    rules = [
        ("2026-01-31T09:00:00", "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=31,-1", 2027), ("2026-03-04T09:30:00", "FREQ=YEARLY;INTERVAL=3;BYMONTH=2,3;BYDAY=1MO,-1FR", 2045),
        ("2026-03-04T09:30:00", "FREQ=YEARLY;BYWEEKNO=9,-2;BYDAY=TH,SU;WKST=SU", 2040), ("2026-03-04T09:30:00", "FREQ=WEEKLY;INTERVAL=3;BYDAY=SU,TU;WKST=SU", 2027),
        ("2026-03-04T09:30:00", "FREQ=DAILY;INTERVAL=5;BYHOUR=0,9,23", 2027), ("2026-03-04T09:30:00", "FREQ=HOURLY;INTERVAL=7;BYDAY=MO,SA", 2027),
        ("2026-03-04T09:30:15", "FREQ=MINUTELY;INTERVAL=11;BYHOUR=3,4", 2027), ("2026-03-04T09:30:15", "FREQ=SECONDLY;INTERVAL=1000;BYMINUTE=5,6", 2027),
        ("2026-03-04T09:30:15", "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1,2", 2027),
    ]
    for start, text, year in rules:
        end = f"UNTIL={year}1231T000000Z"
        whole = times(start, f"{text};{end}")
        assert len(whole) > 3, text
        from_, to = whole[len(whole) // 3], whole[2 * len(whole) // 3]
        inside = times(start, f"{text};{end}", {"from": from_, "to": to})
        assert inside == [t for t in whole if from_ <= t <= to], text
        # with no end of its own, and a window far from the start
        far = times(start, text, {"from": "2038-01-01T00:00:00", "to": "2039-12-31T00:00:00"})
        assert far and all("2038-01-01" <= t <= "2039-12-31T00:00:00" for t in far), text
        # with a count, the times before the window still count
        counted = times(start, f"{text};COUNT={len(whole)}")
        assert counted == whole[:len(counted)]
        assert times(start, f"{text};COUNT={len(whole)}", {"from": from_, "to": to}) == [t for t in counted if from_ <= t <= to], text


def test_ids_the_guard_counts_the_periods_of_a_sub_daily_rule_too_and_a_rule_that_can_never_match_ends():
    e = event("2026-12-01T09:00:00", {"frequency": "secondly"})
    with pytest.raises(StoreError) as error:
        Recurrence.ids(e, {"to": wall("2027-12-01T00:00:00")})
    assert error.value.type == "tooManyOccurrences"
    assert len(Recurrence.ids(e, {"to": wall("2026-12-01T09:00:10")})) == 11
    with pytest.raises(StoreError) as error:
        Recurrence.ids(e, {"to": wall("2026-12-01T09:00:10")}, steps=5)
    assert error.value.type == "tooManyOccurrences"
    # February has no 30th: only the start, and the rule is gone through to the end of the window and no further
    assert Recurrence.ids(event("2026-12-01T09:00:00", {"frequency": "yearly", "byMonth": ["2"], "byMonthDay": [30]}), {"to": wall("2030-01-01T00:00:00")}) == ["2026-12-01T09:00:00"]
    with pytest.raises(StoreError) as error:
        Recurrence.ids(event("2026-12-01T09:00:00", {"frequency": "yearly", "byMonth": ["2"], "byMonthDay": [30], "count": 2}))
    assert error.value.type == "tooManyOccurrences"


def test_a_rule_goes_to_the_year_9999_and_no_further():
    assert Recurrence.ids(event("9998-06-01T09:00:00", {"frequency": "yearly"}), {"to": wall("9999-12-31T23:59:59")}) == ["9998-06-01T09:00:00", "9999-06-01T09:00:00"]
    with pytest.raises(StoreError) as error:
        Recurrence.ids(event("9998-06-01T09:00:00", {"frequency": "monthly", "byMonthDay": [31], "byMonth": ["2"]}))
    assert error.value.type == "tooManyOccurrences"


def test_occurrence_ids_are_made_and_told_apart_and_an_occurrence_is_the_event_as_that_time():
    assert Occurrence.id_of("swim", "2026-12-21T18:00:00") == "swim#2026-12-21T18:00:00"
    assert Occurrence.split("swim#2026-12-21T18:00:00") == {"eventId": "swim", "recurrenceId": "2026-12-21T18:00:00"}
    for id in ["swim", "swim#", "#2026-12-21T18:00:00", "swim#tomorrow", None]:
        assert Occurrence.split(id) is None, str(id)

    swim = event("2026-11-30T18:00:00", {"frequency": "weekly", "count": 5},
                 id="swim", uid="swim@example.org", title="Swimming",
                 recurrenceOverrides={"2026-12-14T18:00:00": {"excluded": True}, "2026-12-21T18:00:00": {"start": "2026-12-21T19:00:00", "title": "Late swim"}})
    plain = Occurrence.of(swim, "2026-12-07T18:00:00")
    assert plain == {"id": "swim#2026-12-07T18:00:00", "uid": "swim@example.org", "baseEventId": "swim", "title": "Swimming", "start": "2026-12-07T18:00:00", "timeZone": "Europe/Madrid", "duration": "PT1H",
                     "recurrenceId": "2026-12-07T18:00:00", "recurrenceIdTimeZone": "Europe/Madrid"}
    moved = Occurrence.of(swim, "2026-12-21T18:00:00")
    assert moved["start"] == "2026-12-21T19:00:00"
    assert moved["title"] == "Late swim"
    assert moved["recurrenceId"] == "2026-12-21T18:00:00"
    assert "recurrenceRules" not in moved and "recurrenceOverrides" not in moved
    assert Occurrence.of(swim, "2026-12-14T18:00:00") is None, "excluded"
    assert Occurrence.of(swim, "2026-12-08T18:00:00") is None, "not given by the rules"
    assert Occurrence.of(swim, "2027-01-04T18:00:00") is None, "after the count"
    assert Occurrence.of({"id": "x", "start": "2026-12-01T09:00:00"}, "2026-12-01T09:00:00") is None, "not recurring"
    # an event with no zone has no recurrenceIdTimeZone
    assert "recurrenceIdTimeZone" not in Occurrence.of({**swim, "timeZone": None}, "2026-12-07T18:00:00")
    # an override that cannot be applied as a patch
    broken = {**swim, "recurrenceOverrides": {"2026-12-07T18:00:00": {"nothing/here": 1}}}
    with pytest.raises(StoreError) as error:
        Occurrence.of(broken, "2026-12-07T18:00:00")
    assert error.value.type == "invalidPatch"
