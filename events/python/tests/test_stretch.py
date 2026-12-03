import pytest

from pimpinela_core.errors import StoreError

from pimpinela_events.local_date_time import LocalDateTime
from pimpinela_events.stretch import Stretch


def at(text):
    return LocalDateTime.parse_utc(text)


def test_rewrite_after_and_before_of_one_condition_become_one_stretch_at_any_depth_and_the_rest_of_the_condition_stays():
    filter = {"operator": "OR", "conditions": [{"after": "2026-12-06T00:00:00Z", "before": "2026-12-07T00:00:00Z", "role": "core"}, {"operator": "NOT", "conditions": [{"before": "2026-12-01T00:00:00Z"}]}, {"title": "x"}]}
    assert Stretch.rewrite(filter) == {"operator": "OR", "conditions": [
        {"role": "core", "@stretch": {"after": at("2026-12-06T00:00:00Z"), "before": at("2026-12-07T00:00:00Z")}},
        {"operator": "NOT", "conditions": [{"@stretch": {"after": None, "before": at("2026-12-01T00:00:00Z")}}]},
        {"title": "x"},
    ]}
    assert Stretch.rewrite(None) is None
    assert Stretch.rewrite({"title": "x"}) == {"title": "x"}


def test_rewrite_a_bound_that_is_neither_a_utc_date_time_nor_a_local_date_time_is_invalid_arguments_and_a_name_of_the_inside_is_not_for_clients():
    for bad in ["tomorrow", "2026-12-06", 5, None]:
        with pytest.raises(StoreError) as error:
            Stretch.rewrite({"after": bad})
        assert error.value.type == "invalidArguments", str(bad)
    # with no Z it is a wall time of the zone of the query
    assert Stretch.rewrite({"after": "2026-12-06T09:00:00"}, "Europe/Madrid") == {"@stretch": {"after": at("2026-12-06T08:00:00Z"), "before": None}}
    assert Stretch.rewrite({"after": "2026-12-06T09:00:00"}) == {"@stretch": {"after": at("2026-12-06T09:00:00Z"), "before": None}}
    assert Stretch.window({"after": "2026-12-06T09:00:00", "before": "2026-12-06T10:00:00Z"}, "Europe/Madrid") == {"after": at("2026-12-06T08:00:00Z"), "before": at("2026-12-06T10:00:00Z")}
    with pytest.raises(StoreError) as error:
        Stretch.rewrite({"@stretch": {"after": 1}})
    assert error.value.type == "unsupportedFilter"


def test_window_the_stretch_every_event_of_the_answer_has_to_respect_from_the_condition_and_from_the_ands_not_from_or_or_not():
    a, b, c, d = (at(text) for text in ["2026-12-01T00:00:00Z", "2026-12-10T00:00:00Z", "2026-12-03T00:00:00Z", "2026-12-08T00:00:00Z"])
    assert Stretch.window({"after": "2026-12-01T00:00:00Z", "before": "2026-12-10T00:00:00Z"}) == {"after": a, "before": b}
    assert Stretch.window({"operator": "AND", "conditions": [{"after": "2026-12-01T00:00:00Z", "before": "2026-12-10T00:00:00Z"}, {"after": "2026-12-03T00:00:00Z"}, {"before": "2026-12-08T00:00:00Z", "title": "x"}]}) == {"after": c, "before": d}
    assert Stretch.window({"operator": "OR", "conditions": [{"after": "2026-12-01T00:00:00Z", "before": "2026-12-10T00:00:00Z"}]}) == {}
    assert Stretch.window({"operator": "NOT", "conditions": [{"after": "2026-12-01T00:00:00Z"}]}) == {}
    assert Stretch.window({"title": "x"}) == {"after": None, "before": None}
    assert Stretch.window(None) == {}


def test_matches_a_row_with_a_span_uses_the_stretch_rule_a_recurring_one_that_is_not_expanded_is_in_if_one_of_its_times_is():
    from pimpinela_events.times import Span
    row = {"@span": Span(at("2026-12-06T16:00:00Z"), at("2026-12-06T17:00:00Z"))}
    assert Stretch.matches(row, {"after": at("2026-12-06T16:30:00Z"), "before": at("2026-12-06T18:00:00Z")}) is True
    assert Stretch.matches(row, {"after": at("2026-12-06T17:00:00Z")}) is False
    assert Stretch.matches({"@span": None}, {}) is False
    weekly = {"id": "w", "start": "2026-12-01T09:00:00", "timeZone": "UTC", "duration": "PT1H", "recurrenceRules": [{"frequency": "weekly", "count": 3}], "@recurring": True, "@zone": "UTC"}
    assert Stretch.matches(weekly, {"after": at("2026-12-02T00:00:00Z"), "before": at("2026-12-08T00:00:00Z")}) is False
    assert Stretch.matches(weekly, {"after": at("2026-12-02T00:00:00Z"), "before": at("2026-12-08T09:00:01Z")}) is True
    assert Stretch.matches(weekly, {"after": at("2026-12-15T09:30:00Z")}) is True
    assert Stretch.matches(weekly, {"after": at("2026-12-15T10:00:00Z")}) is False
    assert Stretch.matches({**weekly, "recurrenceRules": [{"frequency": "weekly"}]}, {"after": at("2090-01-01T00:00:00Z")}) is True


def test_wall_window_the_stretch_in_the_wall_time_of_a_zone_with_the_length_of_the_event_before_it_and_a_day_of_slack_at_each_side():
    import math
    event = {"duration": "P1DT2H"}
    window = Stretch.wall_window(event, "UTC", {"after": at("2026-12-10T00:00:00Z"), "before": at("2026-12-11T00:00:00Z")})
    assert LocalDateTime.format(window["from"]) == "2026-12-06T22:00:00"
    assert LocalDateTime.format(window["to"]) == "2026-12-13T00:00:00"
    assert Stretch.wall_window(event, "UTC", {}) == {"from": -math.inf, "to": math.inf}
