from pimpinela_events.local_date_time import LocalDateTime
from pimpinela_events.times import Span, Times

from .test_time import in_device


def at(text):
    return LocalDateTime.parse_utc(text)


def span(event, *zone):
    found = Times.span(event, *zone)
    return found and [LocalDateTime.format_utc(found.start), LocalDateTime.format_utc(found.end)]


def test_span_a_start_and_a_duration_in_the_zone_of_the_event():
    assert span({"start": "2026-12-01T10:00:00", "timeZone": "Europe/Madrid", "duration": "PT1H"}) == ["2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z"]
    assert span({"start": "2026-07-01T10:00:00", "timeZone": "Europe/Madrid", "duration": "PT1H30M"}) == ["2026-07-01T08:00:00Z", "2026-07-01T09:30:00Z"]


def test_span_a_start_alone_or_an_end_alone_is_an_instant_and_so_is_pt0s():
    assert span({"start": "2026-12-01T10:00:00", "timeZone": "Europe/Madrid"}) == ["2026-12-01T09:00:00Z", "2026-12-01T09:00:00Z"]
    assert span({"start": "2026-12-01T10:00:00", "timeZone": "UTC", "duration": "PT0S"}) == ["2026-12-01T10:00:00Z", "2026-12-01T10:00:00Z"]
    assert span({"events.end": "2026-12-01T10:00:00", "timeZone": "Europe/Madrid"}) == ["2026-12-01T09:00:00Z", "2026-12-01T09:00:00Z"]


def test_span_an_end_and_a_duration_give_the_start_backwards():
    assert span({"events.end": "2026-12-20T22:00:00", "timeZone": "Europe/Madrid", "duration": "PT3H"}) == ["2026-12-20T18:00:00Z", "2026-12-20T21:00:00Z"]


def test_span_a_floating_event_or_one_that_cannot_be_read_has_none():
    assert Times.span({"duration": "PT30M"}) is None
    assert Times.span({}) is None
    assert Times.span({"start": "tomorrow", "duration": "PT30M"}) is None
    assert Times.span({"start": "2026-12-01T10:00:00", "duration": "soon"}) is None
    assert Times.span({"start": "2026-12-01T10:00:00", "duration": None}) is None


def test_span_with_no_zone_the_event_is_read_in_the_one_it_is_given_utc_by_default_and_an_all_day_event_is_whole_days():
    xmas = {"start": "2026-12-24T00:00:00", "timeZone": None, "showWithoutTime": True, "duration": "P2D"}
    assert span(xmas) == ["2026-12-24T00:00:00Z", "2026-12-26T00:00:00Z"]
    assert span(xmas, "Europe/Madrid") == ["2026-12-23T23:00:00Z", "2026-12-25T23:00:00Z"]
    assert span({"start": "2026-12-24T00:00:00", "showWithoutTime": True, "duration": "P1D"}, "Europe/Madrid") == ["2026-12-23T23:00:00Z", "2026-12-24T23:00:00Z"]
    assert span({"start": "2026-12-24T00:00:00", "timeZone": "Asia/Tokyo", "duration": "P1D"}, "Europe/Madrid") == ["2026-12-23T15:00:00Z", "2026-12-24T15:00:00Z"]


def test_span_days_are_nominal_and_hours_are_exact_across_a_clock_change():
    # Madrid, the night the clocks go back (2026-10-25, 03:00 to 02:00): P1D is one calendar day (25 hours), PT24H are 24
    assert span({"start": "2026-10-25T00:00:00", "timeZone": "Europe/Madrid", "duration": "P1D"}) == ["2026-10-24T22:00:00Z", "2026-10-25T23:00:00Z"]
    assert span({"start": "2026-10-25T00:00:00", "timeZone": "Europe/Madrid", "duration": "PT24H"}) == ["2026-10-24T22:00:00Z", "2026-10-25T22:00:00Z"]
    # backwards, the same: an end at midnight after that day minus P1D
    assert span({"events.end": "2026-10-26T00:00:00", "timeZone": "Europe/Madrid", "duration": "P1D"}) == ["2026-10-24T22:00:00Z", "2026-10-25T23:00:00Z"]


def test_in_stretch_is_half_open_and_one_with_a_length_needs_to_overlap_and_one_with_none_needs_its_instant_inside_and_a_floating_one_is_never_in():
    a, b = at("2026-12-06T16:00:00Z"), at("2026-12-06T17:45:00Z")
    long = Span(a, b)
    assert Times.in_stretch(long, at("2026-12-06T15:30:00Z"), a) is False, "ends as it starts"
    assert Times.in_stretch(long, at("2026-12-06T15:30:00Z"), a + 1) is True
    assert Times.in_stretch(long, b, b + 1000) is False, "starts as it ends"
    assert Times.in_stretch(long, b - 1, b + 1000) is True
    assert Times.in_stretch(long, None, None) is True
    point = Span(a, a)
    assert Times.in_stretch(point, a, a + 1) is True, "the start of the stretch is in"
    assert Times.in_stretch(point, a - 1, a) is False, "the end is out"
    assert Times.in_stretch(point, a + 1) is False
    assert Times.in_stretch(None, None, None) is False


def test_span_the_fallback_zone_can_be_none_the_clock_of_the_device_for_an_event_with_no_zone_or_all_day():
    with in_device("Europe/Madrid"):
        assert span({"start": "2026-12-01T10:00:00", "duration": "PT1H"}, None) == ["2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z"]
        assert span({"start": "2026-07-01T10:00:00", "duration": "PT1H"}, None) == ["2026-07-01T08:00:00Z", "2026-07-01T09:00:00Z"]
        assert span({"start": "2026-12-01T00:00:00", "showWithoutTime": True, "timeZone": None, "duration": "P2D"}, None) == ["2026-11-30T23:00:00Z", "2026-12-02T23:00:00Z"]
        assert span({"events.end": "2026-12-20T22:00:00", "duration": "PT3H"}, None) == ["2026-12-20T18:00:00Z", "2026-12-20T21:00:00Z"]
        assert span({"start": "2026-12-01T10:00:00", "timeZone": "America/New_York", "duration": "PT1H"}, None) == ["2026-12-01T15:00:00Z", "2026-12-01T16:00:00Z"], "an event with a zone keeps it"
        assert span({"start": "2026-12-01T10:00:00", "duration": "PT1H"}, "Asia/Tokyo") == ["2026-12-01T01:00:00Z", "2026-12-01T02:00:00Z"], "a named fallback"
        assert span({"start": "2026-12-01T10:00:00", "duration": "PT1H"}) == ["2026-12-01T10:00:00Z", "2026-12-01T11:00:00Z"], "UTC by default"
