import pytest

from pimpinela_core.errors import StoreError

from pimpinela_events.calendar_store import CalendarStore

from .data import dataset


def ids(store, args=None):
    return store.query(args)["ids"]


def test_calendar_a_name_is_needed_defaults_are_set_and_sharing_is_not_in_this_draft():
    calendars = CalendarStore(dataset("calendars"))
    r = calendars.set({"create": {
        "a": {"name": "Work"}, "b": {"color": "red"}, "c": {"name": "X", "timeZone": "Mars/Olympus"}, "d": {"name": "X", "shareWith": {}},
        "e": {"name": "Y", "calendar.role": "league", "sortOrder": 5, "isVisible": False}, "f": {"name": "Z", "sources": [{"provider": "ics", "ref": "a"}]},
    }})
    assert r["notCreated"] == {"b": {"type": "invalidProperties", "properties": ["name"]}, "c": {"type": "invalidProperties", "properties": ["timeZone"]}, "d": {"type": "invalidProperties", "properties": ["shareWith"]}}
    a, e = calendars.get({"ids": [r["created"]["a"]["id"], r["created"]["e"]["id"]]})["list"]
    assert a == {"id": r["created"]["a"]["id"], "name": "Work", "sortOrder": 0, "isVisible": True}
    assert e["calendar.role"] == "league"
    assert ids(calendars, {"sort": [{"property": "sortOrder", "isAscending": False}], "limit": 1}) == [r["created"]["e"]["id"]]
    assert ids(calendars, {"filter": {"isVisible": False}}) == [r["created"]["e"]["id"]]
    assert ids(calendars, {"filter": {"name": "sport"}}) == ["cal-sport"]
    assert ids(calendars, {"filter": {"source": {"provider": "ics", "ref": "a"}}}) == [r["created"]["f"]["id"]]
    with pytest.raises(StoreError) as error:
        calendars.query({"sort": [{"property": "color"}]})
    assert error.value.type == "unsupportedSort"


def test_calendar_is_visible_only_matches_a_boolean_and_a_calendar_that_does_not_say_is_visible():
    calendars = CalendarStore(dataset("calendars"))
    calendars.set({"create": {"a": {"id": "hidden", "name": "Hidden", "isVisible": False}}})
    assert ids(calendars, {"filter": {"isVisible": True}}) == ["cal-personal", "cal-sport"]
    assert ids(calendars, {"filter": {"isVisible": 1}}) == []
    with pytest.raises(StoreError) as error:
        calendars.query({"filter": {"source": "ics"}})
    assert error.value.type == "invalidArguments"
