import os
import time
from contextlib import contextmanager

import pytest

from pimpinela_events.duration import Duration
from pimpinela_events.local_date_time import DAY, LocalDateTime
from pimpinela_events.zone import Zone


def wall(text):
    return LocalDateTime.parse(text)


def instant(text):
    return LocalDateTime.parse_utc(text)


def test_local_date_time_reads_only_real_dates_and_times_without_a_zone_and_writes_them_back_the_same():
    for text in ["2026-12-30T09:00:00", "2024-02-29T23:59:59", "2026-12-30T09:00:00.5", "0001-01-01T00:00:00", "9999-12-31T23:59:59.999"]:
        assert wall(text) is not None, text
        assert LocalDateTime.format(wall(text)) == text
    assert LocalDateTime.format(wall("2026-12-30T09:00:00.120")) == "2026-12-30T09:00:00.12"
    for text in ["tomorrow", "2026-12-30", "2026-12-30T09:00", "2026-02-30T09:00:00", "2026-13-01T00:00:00", "2026-12-30T24:00:00", "2026-12-30T09:00:00Z", "2026-12-30 09:00:00",
                 "0000-01-01T00:00:00", "2026-12-30T09:00:00\n", "٢٠٢٦-12-30T09:00:00", None, 5]:
        assert wall(text) is None, str(text)
    assert wall("2025-02-29T00:00:00") is None
    assert wall("2026-12-31T00:00:00") - wall("2026-12-30T00:00:00") == DAY


def test_local_date_time_agrees_with_the_calendar_of_datetime_and_goes_past_9999():
    import datetime
    for ordinal in range(1, 3_650_000, 997):
        date = datetime.date.fromordinal(ordinal)
        text = f"{date.year:04d}-{date.month:02d}-{date.day:02d}T12:34:56"
        assert wall(text) == (ordinal - 719163) * DAY + 45296000
        assert LocalDateTime.format(wall(text)) == text
    from pimpinela_events.local_date_time import civil_from_days, days_from_civil
    assert civil_from_days(days_from_civil(10000, 1, 1)) == (10000, 1, 1)
    assert days_from_civil(2026, 13, 1) == days_from_civil(2027, 1, 1)
    assert days_from_civil(2026, 3, 0) == days_from_civil(2026, 2, 28)


def test_an_instant_needs_the_z_and_is_written_with_it():
    assert instant("2026-12-30T08:00:00Z") == 1798617600000
    assert LocalDateTime.format_utc(1798617600000) == "2026-12-30T08:00:00Z"
    assert instant("2026-12-30T08:00:00") is None
    assert instant("2026-12-30T08:00:00+01:00") is None


def test_duration_tells_nominal_days_from_exact_time_and_has_no_sign_unless_it_is_asked_for():
    assert Duration.parse("PT1H30M") == (False, 0, 5400000)
    assert Duration.parse("P2W") == (False, 14, 0)
    assert Duration.parse("P1DT12H") == (False, 1, 43200000)
    assert Duration.parse("PT0S") == (False, 0, 0)
    assert Duration.parse("PT1.5S") == (False, 0, 1500)
    assert Duration.parse("-PT15M", signed=True) == (True, 0, 900000)
    for text in ["-PT15M", "P", "PT", "P1DT", "1H", "PT1H1D", "P1.5D", "", "PT1H\n", None, 3]:
        assert Duration.parse(text) is None, str(text)
    assert Duration.is_valid("PT1H") is True
    assert Duration.is_valid("1 hour") is False


def test_zone_the_platform_database_says_what_is_a_zone_and_what_the_offset_is():
    assert Zone.is_known("Europe/Madrid") is True
    assert Zone.is_known("UTC") is True
    for name in ["Mars/Olympus", "", None, "../etc/passwd", "Europe", 5]:
        assert Zone.is_known(name) is False, str(name)
    assert Zone.offset_at("Europe/Madrid", instant("2026-12-01T09:00:00Z")) == 3600000
    assert Zone.offset_at("Europe/Madrid", instant("2026-07-01T09:00:00Z")) == 7200000
    assert Zone.offset_at("America/New_York", instant("2026-12-01T09:00:00Z")) == -5 * 3600000
    assert Zone.offset_at("Asia/Kolkata", instant("2026-12-01T09:00:00Z")) == 5.5 * 3600000
    with pytest.raises(ValueError):
        Zone.to_wall("Mars/Olympus", 0)


def test_zone_a_wall_time_becomes_an_instant_and_back_in_winter_and_in_summer():
    assert Zone.to_instant("Europe/Madrid", wall("2026-12-01T10:00:00")) == instant("2026-12-01T09:00:00Z")
    assert Zone.to_instant("Europe/Madrid", wall("2026-07-01T10:00:00")) == instant("2026-07-01T08:00:00Z")
    assert Zone.to_instant("UTC", wall("2026-07-01T10:00:00")) == instant("2026-07-01T10:00:00Z")
    assert LocalDateTime.format(Zone.to_wall("Europe/Madrid", instant("2026-12-01T09:00:00Z"))) == "2026-12-01T10:00:00"
    assert LocalDateTime.format(Zone.to_wall("Pacific/Auckland", instant("2026-12-01T09:00:00Z"))) == "2026-12-01T22:00:00"
    assert Zone.to_wall("Europe/Madrid", instant("2026-12-01T09:00:00.250Z")) == wall("2026-12-01T10:00:00.25")


def test_zone_the_hour_that_does_not_exist_uses_the_offset_from_before_the_change_and_the_one_that_happens_twice_is_the_first():
    # Europe/Madrid, 2026: the clocks go forward on March 29 at 02:00 (to 03:00) and back on October 25 at 03:00 (to 02:00)
    assert Zone.to_instant("Europe/Madrid", wall("2026-03-29T02:30:00")) == instant("2026-03-29T01:30:00Z")
    assert Zone.to_instant("Europe/Madrid", wall("2026-10-25T02:30:00")) == instant("2026-10-25T00:30:00Z")
    assert Zone.to_instant("Europe/Madrid", wall("2026-10-25T03:30:00")) == instant("2026-10-25T02:30:00Z")
    assert Zone.to_instant("Europe/Madrid", wall("2026-03-29T03:30:00")) == instant("2026-03-29T01:30:00Z")


@contextmanager
def in_device(zone):
    """Runs a body with the device in another zone: the C library reads `TZ` again when `tzset` is called."""
    before = os.environ.get("TZ")
    os.environ["TZ"] = zone
    time.tzset()
    try:
        yield
    finally:
        if before is None:
            del os.environ["TZ"]
        else:
            os.environ["TZ"] = before
        time.tzset()


def test_zone_device_wall_of_and_instant_of_a_zone_as_before_and_none_is_the_clock_of_the_device():
    with in_device("Europe/Madrid"):
        assert Zone.device() == "Europe/Madrid"
        assert Zone.wall_of(instant("2026-12-01T09:00:00Z"), "America/New_York") == wall("2026-12-01T04:00:00")
        assert Zone.instant_of(wall("2026-12-01T04:00:00"), "America/New_York") == instant("2026-12-01T09:00:00Z")
        assert Zone.wall_of(instant("2026-12-01T09:00:00Z"), None) == wall("2026-12-01T10:00:00")
        assert Zone.wall_of(instant("2026-07-01T09:00:00Z"), None) == wall("2026-07-01T11:00:00"), "summer time"
        assert Zone.instant_of(wall("2026-07-01T11:00:00"), None) == instant("2026-07-01T09:00:00Z")
        assert Zone.wall_of(instant("2026-12-01T09:00:00.250Z"), None) == wall("2026-12-01T10:00:00.25"), "milliseconds are kept"
    with in_device("America/New_York"):
        assert Zone.device() == "America/New_York"
        assert Zone.wall_of(instant("2026-12-01T09:00:00Z"), None) == wall("2026-12-01T04:00:00")
        assert Zone.instant_of(wall("2026-12-01T04:00:00"), None) == instant("2026-12-01T09:00:00Z")


def test_zone_instant_of_on_the_device_clock_a_skipped_wall_time_uses_the_offset_from_before_and_a_repeated_one_is_the_first_and_a_round_trip_gives_the_wall_time_back():
    with in_device("Europe/Madrid"):
        assert Zone.instant_of(wall("2026-03-29T02:30:00"), None) == instant("2026-03-29T01:30:00Z"), "skipped: read with the offset from before"
        assert Zone.instant_of(wall("2026-10-25T02:30:00"), None) == instant("2026-10-25T00:30:00Z"), "repeated: the first"
        for text in ["2026-01-15T00:00:00", "2026-06-15T23:59:59", "2026-10-26T00:00:00", "0050-05-05T05:05:05"]:
            assert Zone.wall_of(Zone.instant_of(wall(text), None), None) == wall(text), text


def test_zone_device_is_none_when_the_name_is_not_one_the_platform_knows():
    with in_device("Mars/Olympus"):
        assert Zone.device() is None
