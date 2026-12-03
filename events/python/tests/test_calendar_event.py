from pimpinela_events.calendar_event import CalendarEvent
from pimpinela_events.contact_reference import ContactReference
import re

OK = {"id": "e", "@type": "Event", "title": "Checkup", "start": "2026-12-30T09:00:00", "timeZone": "Europe/Madrid", "duration": "PT30M", "calendarIds": {"cal-personal": True}}
CAL = {"calendarIds": {"c": True}}


def without(event, *names):
    return {name: value for name, value in event.items() if name not in names}


def check(changes=None, before=None, calendars=None, remove=()):
    return CalendarEvent.check(without({**OK, **(changes or {})}, *remove), before, calendars)


def test_check_a_whole_event_passes_and_so_do_the_other_combinations_of_time_that_model_2_3_allows():
    assert CalendarEvent.check(OK) == []
    assert check(remove=["duration"]) == [], "a start alone"
    assert CalendarEvent.check({"id": "f", **CAL, "duration": "PT30M"}) == [], "floating"
    assert CalendarEvent.check({"id": "f", **CAL, "events.end": "2026-12-20T22:00:00", "duration": "PT3H"}) == [], "anchored on its end, with a length"
    assert CalendarEvent.check({"id": "f", **CAL, "events.end": "2026-12-20T22:00:00"}) == [], "anchored on its end"
    assert CalendarEvent.check({"id": "f", **CAL, "start": "2026-12-30T09:00:00", "timeZone": None, "showWithoutTime": True, "duration": "P2D"}) == []


def test_check_the_combinations_of_time_that_are_refused_name_the_properties_in_the_order_of_the_spec():
    assert CalendarEvent.check({"id": "f", **CAL, "title": "x"}) == ["start", "duration", "events.end"]
    assert check({"events.end": "2026-12-30T10:00:00"}) == ["events.end"]
    assert check({"events.end": "2026-12-30T10:00:00"}, remove=["duration"]) == ["events.end"]
    assert check({"start": "tomorrow"}) == ["start"]
    assert check({"duration": "1h"}) == ["duration"]
    assert check({"duration": "-PT1H"}) == ["duration"]
    assert check({"events.end": "later"}, remove=["start"]) == ["events.end"]
    assert check({"timeZone": "Mars/Olympus"}) == ["timeZone"]
    assert check({"start": "2026-02-30T09:00:00"}) == ["start"]


def test_check_a_recurrence_needs_a_start_and_a_rule_the_store_does_not_understand_is_refused():
    rule = {"@type": "RecurrenceRule", "frequency": "daily"}
    assert CalendarEvent.check({"id": "f", **CAL, "duration": "PT1H", "recurrenceRules": [rule]}) == ["recurrenceRules"]
    assert CalendarEvent.check({"id": "f", **CAL, "duration": "PT1H", "recurrenceOverrides": {"2026-12-30T09:00:00": {}}}) == ["recurrenceOverrides"]
    assert CalendarEvent.check({"id": "f", **CAL, "duration": "PT1H", "recurrenceRules": []}) == []
    assert check({"recurrenceRules": [rule], "recurrenceOverrides": {"2026-12-31T09:00:00": {"excluded": True}}}) == []
    assert check({"recurrenceRules": [{"frequency": "daily", "rscale": "hebrew"}]}) == ["recurrenceRules"]
    assert check({"recurrenceRules": [rule], "excludedRecurrenceRules": [{"frequency": "daily", "skip": "forward"}]}) == ["excludedRecurrenceRules"]
    assert check({"recurrenceOverrides": {"tomorrow": {"excluded": True}}}) == ["recurrenceOverrides"]
    # the rules that only the whole RFC 5545 has are understood
    assert check({"recurrenceRules": [{"frequency": "monthly", "byDay": [{"day": "mo"}], "bySetPosition": [-1], "byHour": [9]}]}) == []


def test_check_jscalendar_properties_are_checked_by_type_the_unknown_ones_are_refused_those_with_a_dot_of_another_owner_are_kept_and_the_events_ones_must_be_known():
    assert check({"colour": "red"}) == ["colour"]
    assert check({"events.colour": "red"}) == ["events.colour"]
    assert check({"events.gap": "PT0S"}) == ["events.gap"], "only inside a relation"
    assert check({"calendar.pinned": True, "calendar.kind": {"deep": [1, 2]}, "x.y": None}) == []
    assert check({"@type": "Task"}) == ["@type"]
    assert check({"title": 5, "description": [], "keywords": {"a": False}, "priority": 12, "privacy": "friends", "useDefaultAlerts": "yes", "locations": []}) == [
        "title", "description", "keywords", "priority", "privacy", "useDefaultAlerts", "locations"]
    assert check({"description": "Bring the card", "keywords": {"a": True}, "priority": 3, "privacy": "private", "alerts": {"a1": {"trigger": {"offset": "-PT15M"}}}, "participants": {"p1": {"name": "Vega"}},
                  "status": "tentative"}) == []
    assert check({"events.role": "core", "events.type": "SportsEvent", "events.pinned": True, "events.sources": [{"provider": "ics", "ref": "abc"}, {"provider": "survey"}]}) == []
    assert check({"events.sources": [{"ref": "abc"}]}) == ["events.sources"]
    # a boolean is not a number, and a null is not nothing
    assert check({"priority": True, "sequence": 1.5, "title": None}) == ["title", "priority", "sequence"]


def test_check_a_route_needs_two_places_or_more_a_stay_is_only_in_locations():
    airport = {"@type": "Location", "name": "Airport"}
    assert check({"events.route": [airport]}) == ["events.route"]
    assert check({"events.route": [airport, {"name": "Depot", "links": {"k1": ContactReference.link("depot")}}]}) == []
    assert check({"events.route": []}) == ["events.route"]


def test_check_what_only_the_store_sets_cannot_be_sent_or_changed_and_a_hash_is_not_allowed_in_an_id():
    assert check({"utcStart": "2026-12-30T08:00:00Z"}) == ["utcStart"]
    assert check({"created": "2026-12-30T08:00:00Z"}) == ["created"]
    assert check({"recurrenceId": "2026-12-30T09:00:00"}) == ["recurrenceId"]
    assert check({"baseEventId": "x"}) == ["baseEventId"]
    before = {**OK, "created": "2026-12-01T00:00:00Z", "updated": "2026-12-01T00:00:00Z"}
    assert CalendarEvent.check({**before, "title": "New"}, before) == [], "what it already had is not a change"
    assert CalendarEvent.check({**before, "updated": "2026-12-02T00:00:00Z"}, before) == ["updated"]
    assert CalendarEvent.check(without(before, "created"), before) == ["created"]
    assert CalendarEvent.check({**OK, "id": "a#b"}) == ["id"]


def test_check_calendar_ids_is_a_map_of_true_with_at_least_one_calendar_which_has_to_exist_if_the_store_knows_them():
    assert check({"calendarIds": {}}) == ["calendarIds"]
    assert check({"calendarIds": {"a": False}}) == ["calendarIds"]
    assert check({"calendarIds": ["a"]}) == ["calendarIds"]
    assert check(remove=["calendarIds"]) == ["calendarIds"], "an event is always in a calendar"
    assert CalendarEvent.check({"id": "f", "title": "x", "start": "2026-12-30T09:00:00"}) == ["calendarIds"]
    assert check({}, None, {"cal-personal", "cal-sport"}) == []
    assert check({"calendarIds": {"cal-personal": True, "ghost": True}}, None, {"cal-personal"}) == ["calendarIds"]
    assert check({"calendarIds": {"ghost": True}}) == [], "without the calendars to look at, it is not checked"


def test_check_anything_that_is_not_an_object_is_wrong():
    assert CalendarEvent.check([]) == ["@type"]
    assert CalendarEvent.check(None) == ["@type"]


def test_prepare_the_uid_is_the_id_if_there_is_none_the_type_is_event_created_is_set_once_and_updated_on_every_write():
    made = CalendarEvent.prepare({"id": "e", "title": "x", "start": "2026-12-30T09:00:00"}, None, "2026-12-01T10:00:00Z")
    assert made == {"@type": "Event", "id": "e", "title": "x", "start": "2026-12-30T09:00:00", "uid": "e", "created": "2026-12-01T10:00:00Z", "updated": "2026-12-01T10:00:00Z"}
    changed = CalendarEvent.prepare({**made, "title": "y"}, made, "2026-12-02T10:00:00Z")
    assert changed["created"] == "2026-12-01T10:00:00Z"
    assert changed["updated"] == "2026-12-02T10:00:00Z"
    assert CalendarEvent.prepare({"id": "e", "uid": "mine@example.org"}, None, "2026-12-01T10:00:00Z")["uid"] == "mine@example.org"
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", CalendarEvent.prepare({"id": "e"})["updated"])
    # an event that was loaded with no created does not get one when it is changed
    assert "created" not in CalendarEvent.prepare({"id": "e"}, {"id": "e"}, "2026-12-02T10:00:00Z")


def test_contact_reference_the_link_that_refers_to_an_entry_the_ids_found_in_a_place_and_in_a_list_of_places():
    assert ContactReference.link("depot") == {"@type": "Link", "href": "urn:pim:contacts:depot", "rel": "describedby", "contentType": "application/jscontact+json"}
    place = {"name": "North Depot", "links": {"k1": ContactReference.link("depot"), "k2": {"href": "https://example.org", "rel": "related"}, "k3": {"href": "urn:pim:contacts:other", "rel": "alternate"}}}
    assert ContactReference.ids_of(place) == ["depot"]
    assert ContactReference.ids_of({"name": "Airport"}) == []
    assert ContactReference.ids_of(None) == []
    assert ContactReference.includes({"l1": place}, "depot") is True
    assert ContactReference.includes([{"name": "Airport"}, place], "depot") is True
    assert ContactReference.includes({"l1": place}, "other") is False
    assert ContactReference.includes(None, "depot") is False
