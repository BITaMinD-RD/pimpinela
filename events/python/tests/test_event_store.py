import pytest

from pimpinela_core.errors import StoreError

from pimpinela_events.calendar_store import CalendarStore
from pimpinela_events.contact_reference import ContactReference
from pimpinela_events.event_store import EventStore

from .data import dataset


def world(events=None, calendars=None, **options):
    """The events and the calendars of the dataset, with the events looking at their calendars."""
    calendar_store = CalendarStore(dataset("calendars") if calendars is None else calendars)
    event_store = EventStore(dataset("events") if events is None else events, calendar_store, **options)
    return calendar_store, event_store


def ids(store, args=None):
    return store.query(args)["ids"]


def stretch(after, before):
    return {"after": f"{after}Z", "before": f"{before}Z"}


def fails(type, call, *args):
    with pytest.raises(StoreError) as error:
        call(*args)
    assert error.value.type == type


def event_of(name):
    return next(event for event in dataset("events") if event["id"] == name)


def test_get_utc_start_and_utc_end_are_worked_out_when_it_is_read_and_the_calendar_zone_reads_a_zoneless_event():
    _, events = world()
    xmas, trip, shower = events.get({"ids": ["xmas", "trip", "shower"], "properties": ["utcStart", "utcEnd"]})["list"]
    # Christmas is zoneless, in the calendar of Madrid: from midnight there, which is 23:00 of the day before in UTC
    assert xmas == {"id": "xmas", "utcStart": "2026-12-23T23:00:00Z", "utcEnd": "2026-12-25T23:00:00Z"}
    assert trip == {"id": "trip", "utcStart": "2026-12-20T18:00:00Z", "utcEnd": "2026-12-20T21:00:00Z"}
    assert shower == {"id": "shower"}
    # with no calendars to ask, it is read in UTC
    alone = EventStore(dataset("events"))
    assert alone.get({"ids": ["xmas"], "properties": ["utcStart"]})["list"] == [{"id": "xmas", "utcStart": "2026-12-24T00:00:00Z"}]
    # and the event itself is as it was stored: nothing worked out is kept
    assert "utcStart" in events.get({"ids": ["xmas"]})["list"][0]
    assert "utcStart" not in alone._storage.items()[0]
    assert len(EventStore(dataset("events")).get()["list"]) == 8


def test_get_with_no_ids_whole_events_and_never_occurrences_occurrences_come_in_the_order_asked_mixed_with_events():
    _, events = world()
    assert not any("#" in str(event["id"]) for event in events.get()["list"])
    answer = events.get({"ids": ["swim#2026-12-28T18:00:00", "dentist", "ghost", "swim#2026-12-07T18:00:00", "ghost#2026-12-07T18:00:00", "dentist#2026-12-01T10:00:00"],
                         "properties": ["title", "start", "utcStart", "baseEventId"]})
    assert answer["list"] == [
        {"id": "swim#2026-12-28T18:00:00", "title": "Swimming", "start": "2026-12-28T18:00:00", "utcStart": "2026-12-28T17:00:00Z", "baseEventId": "swim"},
        {"id": "dentist", "title": "Dentist", "start": "2026-12-01T10:00:00", "utcStart": "2026-12-01T09:00:00Z"},
        {"id": "swim#2026-12-07T18:00:00", "title": "Swimming", "start": "2026-12-07T18:00:00", "utcStart": "2026-12-07T17:00:00Z", "baseEventId": "swim"},
    ]
    assert answer["notFound"] == ["ghost", "ghost#2026-12-07T18:00:00", "dentist#2026-12-01T10:00:00"]
    fails("invalidArguments", events.get, {"ids": "swim"})
    fails("invalidArguments", events.get, {"properties": "title"})


def test_query_events_with_a_length_with_none_and_floating_ordered_by_start_floating_ones_go_last_whichever_way():
    _, events = world()
    assert ids(events, {"sort": [{"property": "start"}]}) == ["swim", "dentist", "gameday", "gather", "match", "trip", "xmas", "shower"]
    assert ids(events, {"sort": [{"property": "start", "isAscending": False}]}) == ["xmas", "trip", "match", "gather", "gameday", "dentist", "swim", "shower"]
    assert ids(events, {"sort": [{"property": "title"}], "limit": 3}) == ["xmas", "dentist", "trip"]
    fails("unsupportedSort", events.query, {"sort": [{"property": "color"}]})
    fails("unsupportedFilter", events.query, {"filter": {"colour": "red"}})
    fails("unsupportedFilter", events.query, {"filter": {"@stretch": {}}})


def test_query_a_zoneless_event_is_read_in_the_zone_of_its_calendar_and_the_zone_of_the_query_only_reads_the_bounds_that_have_no_z():
    _, events = world()
    # Christmas is zoneless, in the calendar of Madrid: it begins at 23:00Z of the day before, whatever the query says
    around = stretch("2026-12-23T22:00:00", "2026-12-23T23:30:00")
    for time_zone in [None, "UTC", "Europe/Madrid", "Asia/Tokyo"]:
        assert ids(events, {"filter": around, "timeZone": time_zone}) == ["xmas"], str(time_zone)
    assert ids(events, {"filter": stretch("2026-12-23T21:00:00", "2026-12-23T22:59:59")}) == []
    # a bound with no Z is a wall time of the zone of the query: the same stretch, in three ways
    assert ids(events, {"filter": {"after": "2026-12-23T23:00:00", "before": "2026-12-24T00:30:00"}, "timeZone": "UTC"}) == ["xmas"]
    assert "xmas" in ids(events, {"filter": {"after": "2026-12-23T08:00:00", "before": "2026-12-24T00:30:00"}, "timeZone": "Europe/Madrid"}), "00:30 in Madrid is 23:30Z, after the event begins"
    assert "xmas" not in ids(events, {"filter": {"after": "2026-12-23T00:00:00", "before": "2026-12-23T23:00:00"}, "timeZone": "Europe/Madrid"}), "the event begins as the stretch ends"
    assert "xmas" not in ids(events, {"filter": {"after": "2026-12-23T00:00:00", "before": "2026-12-23T23:00:00"}, "timeZone": "Asia/Tokyo"})
    fails("invalidArguments", events.query, {"filter": around, "timeZone": "Mars/Olympus"})

    # get says the same as query for the same event; with no calendar zone it is UTC, and in several calendars the first by id rules
    assert events.get({"ids": ["xmas"], "properties": ["utcStart"]})["list"][0]["utcStart"] == "2026-12-23T23:00:00Z"

    def xmas_in(calendar_ids):
        return world([{**event_of("xmas"), "calendarIds": calendar_ids}], [*dataset("calendars"), {"id": "cal-a", "name": "No zone"}])

    def utc_start_of(pair):
        return pair[1].get({"ids": ["xmas"], "properties": ["utcStart"]})["list"][0]["utcStart"]

    assert utc_start_of(xmas_in({"cal-sport": True, "cal-personal": True})) == "2026-12-23T23:00:00Z", "cal-personal comes first by id"
    assert utc_start_of(xmas_in({"cal-personal": True, "cal-a": True})) == "2026-12-24T00:00:00Z", "cal-a comes first and has no zone: UTC, even if the other has one"
    assert utc_start_of(xmas_in({"cal-sport": True})) == "2026-12-24T00:00:00Z"


def test_query_after_and_before_are_checked_and_one_alone_is_a_half_line_the_stretch_is_half_open():
    _, events = world()
    fails("invalidArguments", events.query, {"filter": {"after": "tomorrow"}})
    fails("invalidArguments", events.query, {"filter": {"before": "2026-12-01T10:00"}})
    assert ids(events, {"filter": {"after": "2026-12-20T20:30:00Z"}, "sort": [{"property": "start"}]}) == ["swim", "trip", "xmas"], "the trip ends at 21:00Z; swim has a time on the 21st and the 28th"
    assert ids(events, {"filter": {"after": "2026-12-20T21:00:00Z"}, "sort": [{"property": "start"}]}) == ["swim", "xmas"], "the trip ends as the stretch begins"
    assert ids(events, {"filter": {"before": "2026-12-01T09:00:00Z"}}) == ["swim"], "the dentist starts as the stretch ends"
    assert ids(events, {"filter": {"before": "2026-12-01T09:00:01Z"}}) == ["dentist", "swim"]


def test_query_not_and_or_over_a_stretch_look_at_the_event_as_a_whole_and_a_recurring_event_that_is_not_expanded_is_in_if_one_of_its_times_is():
    _, events = world()
    sunday = stretch("2026-12-06T00:00:00", "2026-12-07T00:00:00")
    assert ids(events, {"filter": {"operator": "NOT", "conditions": [sunday]}, "sort": [{"property": "start"}]}) == ["swim", "dentist", "trip", "xmas", "shower"], "what is not in the stretch, and the floating one with it"
    assert ids(events, {"filter": {"operator": "OR", "conditions": [sunday, {"uid": "dentist@example.org"}]}, "sort": [{"property": "start"}]}) == ["dentist", "gameday", "gather", "match"]
    # swim has times on Nov 30, Dec 7, Dec 21 (moved to 19:00) and Dec 28; the 14th is excluded
    assert ids(events, {"filter": stretch("2026-12-14T00:00:00", "2026-12-15T00:00:00")}) == [], "the excluded one"
    assert ids(events, {"filter": stretch("2026-12-20T21:30:00", "2026-12-21T18:00:01")}) == ["swim"], "the moved one, 19:00 in Madrid, is at 18:00Z"
    assert ids(events, {"filter": stretch("2026-12-20T21:30:00", "2026-12-21T17:59:59")}) == [], "the one that was at 17:00Z is not there any more"
    assert ids(events, {"filter": {"after": "2026-12-29T00:00:00Z"}}) == [], "swim has no time after its fifth"
    assert ids(events, {"filter": {"after": "2026-12-28T17:30:00Z"}}) == ["swim"]


def test_query_a_rule_with_no_end_is_in_any_stretch_that_is_open_to_the_future_and_is_expanded_only_inside_the_stretch():
    forever = {"id": "forever", "start": "2026-01-01T07:00:00", "timeZone": "UTC", "duration": "PT10M", "recurrenceRules": [{"frequency": "daily"}]}
    _, events = world([forever])
    assert ids(events, {"filter": {"after": "2090-01-01T00:00:00Z"}}) == ["forever"]
    assert ids(events, {"filter": {"before": "2026-01-01T07:00:00Z"}}) == []
    assert ids(events, {"filter": {"before": "2026-01-01T07:00:01Z"}}) == ["forever"]
    week = {"filter": stretch("2026-12-01T00:00:00", "2026-12-04T00:00:00"), "expandRecurrences": True, "calculateTotal": True}
    answer = events.query(week)
    assert answer["ids"] == ["forever#2026-12-01T07:00:00", "forever#2026-12-02T07:00:00", "forever#2026-12-03T07:00:00"]
    assert answer["total"] == 3
    assert ids(events, {**week, "limit": 1, "position": 1}) == ["forever#2026-12-02T07:00:00"]
    assert ids(events, {"filter": {"operator": "AND", "conditions": [stretch("2026-12-01T00:00:00", "2026-12-04T00:00:00"), {"uid": "forever"}]}, "expandRecurrences": True}) == answer["ids"], "the stretch of an AND counts"
    fails("invalidArguments", events.query, {"filter": {"operator": "OR", "conditions": [week["filter"], {"uid": "x"}]}, "expandRecurrences": True})
    fails("invalidArguments", events.query, {"filter": week["filter"], "expandRecurrences": "yes"})


def test_query_an_occurrence_that_began_before_the_stretch_and_is_still_going_is_in_it_and_an_excluded_rule_or_override_leaves_none():
    night = {"id": "night", "start": "2026-12-01T22:00:00", "timeZone": "UTC", "duration": "PT4H", "recurrenceRules": [{"frequency": "daily", "count": 3}],
             "recurrenceOverrides": {"2026-12-02T22:00:00": {"excluded": True}}}
    _, events = world([night])

    def query(after, before):
        return ids(events, {"filter": stretch(after, before), "expandRecurrences": True})

    assert query("2026-12-03T01:00:00", "2026-12-03T01:30:00") == [], "the one of the 2nd is excluded"
    assert query("2026-12-04T01:00:00", "2026-12-04T01:30:00") == ["night#2026-12-03T22:00:00"]
    assert query("2026-12-04T02:00:00", "2026-12-04T03:00:00") == []


def test_query_more_occurrences_than_max_expanded_occurrences_are_refused_and_only_the_recurring_ones_that_are_inside_the_stretch_count():
    daily = {"id": "daily", "start": "2026-01-01T07:00:00", "timeZone": "UTC", "duration": "PT10M", "recurrenceRules": [{"frequency": "daily"}]}
    _, events = world([daily, *[event for event in dataset("events") if event["id"] in ("dentist", "match")]], max_expanded_occurrences=10)

    def expand(after, before):
        return {"filter": stretch(after, before), "expandRecurrences": True}

    assert len([id for id in events.query(expand("2026-12-01T00:00:00", "2026-12-11T00:00:00"))["ids"] if id.startswith("daily#")]) == 10
    fails("tooManyOccurrences", events.query, expand("2026-12-01T00:00:00", "2026-12-12T00:00:00"))
    # without expanding it is the same stretch and nothing is refused
    assert "daily" in ids(events, {"filter": stretch("2026-12-01T00:00:00", "2026-12-12T00:00:00")})
    # the default is 1000
    normal = EventStore([daily])
    fails("tooManyOccurrences", normal.query, expand("2026-01-01T00:00:00", "2029-01-01T00:00:00"))
    assert len(normal.query(expand("2026-01-01T00:00:00", "2028-09-27T00:00:00"))["ids"]) == 1000


def test_query_a_rule_the_store_does_not_understand_is_unsupported_filter_when_it_has_to_be_gone_through_and_not_when_the_event_is_left_alone():
    odd = {"id": "h", "start": "2026-12-01T07:00:00", "timeZone": "UTC", "recurrenceRules": [{"frequency": "daily", "rscale": "hebrew"}]}
    _, events = world([odd])
    assert ids(events) == ["h"]
    fails("unsupportedFilter", events.query, {"filter": stretch("2026-12-01T00:00:00", "2026-12-02T00:00:00"), "expandRecurrences": True})
    fails("unsupportedFilter", events.query, {"filter": stretch("2026-12-01T00:00:00", "2026-12-02T00:00:00")})


def test_query_text_title_location_place_and_participant_find_by_what_the_event_says_and_by_the_contacts_it_refers_to():
    _, events = world()
    assert ids(events, {"filter": {"text": "DOCTOR vega"}}) == []
    assert ids(events, {"filter": {"text": "dr vega"}}) == ["dentist"]
    assert ids(events, {"filter": {"text": "clínic"}}) == ["dentist"], "without accents or case"
    assert ids(events, {"filter": {"title": "shower"}}) == ["shower"]
    assert ids(events, {"filter": {"location": "clinic"}}) == ["dentist"]
    assert ids(events, {"filter": {"description": "x"}}) == []
    assert ids(events, {"filter": {"place": "clinic", "participant": "vega"}}) == ["dentist"]
    assert ids(events, {"filter": {"place": "airport"}}) == [], "the route of the trip has a place that is not a reference"
    fails("invalidArguments", events.query, {"filter": {"inCalendars": "cal-sport"}})
    fails("invalidArguments", events.query, {"filter": {"text": 5}})


def test_query_uid_finds_the_id_and_the_uid_the_members_of_a_group_the_sources_and_the_roles_occurrences_keep_the_uid_of_their_event():
    _, events = world()
    assert ids(events, {"filter": {"uid": "dentist"}}) == ["dentist"]
    assert ids(events, {"filter": {"source": {"provider": "ics"}}}) == ["dentist"]
    assert ids(events, {"filter": {"source": {"provider": "ics", "ref": "abc@example.net"}}}) == ["dentist"]
    assert ids(events, {"filter": {"source": {"provider": "ics", "ref": "other"}}}) == []
    assert ids(events, {"filter": {"role": "gathering"}}) == ["gather"]
    assert ids(events, {"filter": {"parent": "gameday@example.org"}}) == ["gather", "match", "shower"]
    assert ids(events, {"filter": {"inCalendars": ["cal-sport"]}}) == ["gameday", "gather", "match", "shower"]
    assert ids(events, {"filter": {"type": "SportsEvent"}}) == [], "no event of the world has a kind"
    swim = {"filter": {**stretch("2026-12-01T00:00:00", "2026-12-30T00:00:00"), "uid": "swim"}, "expandRecurrences": True}
    assert ids(events, swim) == ["swim#2026-12-07T18:00:00", "swim#2026-12-21T18:00:00", "swim#2026-12-28T18:00:00"]
    assert ids(events, {**swim, "filter": {**swim["filter"], "uid": "swim@example.org"}}) == ids(events, swim)
    assert ids(events, {**swim, "sort": [{"property": "start", "isAscending": False}]}) == ["swim#2026-12-28T18:00:00", "swim#2026-12-21T18:00:00", "swim#2026-12-07T18:00:00"]


def test_set_a_created_event_gets_an_id_its_uid_its_type_and_the_dates_of_the_write_a_given_uid_is_kept():
    _, events = world(now=lambda: "2026-12-01T08:00:00Z")
    r = events.set({"create": {"a": {"title": "A", "start": "2026-12-30T09:00:00", "calendarIds": {"cal-sport": True}},
                               "b": {"title": "B", "duration": "PT1H", "calendarIds": {"cal-sport": True}, "uid": "mine@example.org", "events.role": "shower"}}})
    assert r["notCreated"] == {}
    a, b = events.get({"ids": [r["created"]["a"]["id"], r["created"]["b"]["id"]]})["list"]
    assert a == {"@type": "Event", "id": r["created"]["a"]["id"], "uid": r["created"]["a"]["id"], "title": "A", "start": "2026-12-30T09:00:00", "calendarIds": {"cal-sport": True},
                 "created": "2026-12-01T08:00:00Z", "updated": "2026-12-01T08:00:00Z", "utcStart": "2026-12-30T09:00:00Z", "utcEnd": "2026-12-30T09:00:00Z"}
    assert b["uid"] == "mine@example.org"
    assert "utcStart" not in b


def test_set_every_change_updates_the_updated_date_and_keeps_the_created_one_the_dates_cannot_be_set_from_outside():
    clock = {"now": "2026-12-01T08:00:00Z"}
    _, events = world(now=lambda: clock["now"])
    created = events.set({"create": {"a": {"title": "A", "start": "2026-12-30T09:00:00", "calendarIds": {"cal-sport": True}}}})["created"]
    clock["now"] = "2026-12-02T08:00:00Z"
    r = events.set({"update": {created["a"]["id"]: {"title": "B"}, "dentist": {"updated": "2026-01-01T00:00:00Z"}}})
    assert r["notUpdated"] == {"dentist": {"type": "invalidProperties", "properties": ["updated"]}}
    event = events.get({"ids": [created["a"]["id"]], "properties": ["title", "created", "updated"]})["list"][0]
    assert event == {"id": created["a"]["id"], "title": "B", "created": "2026-12-01T08:00:00Z", "updated": "2026-12-02T08:00:00Z"}


def test_set_an_occurrence_id_cannot_be_created_changed_or_destroyed_a_hash_in_an_id_is_refused():
    _, events = world()
    r = events.set({"create": {"a": {"id": "x#2026-12-01T00:00:00", "title": "A", "start": "2026-12-30T09:00:00", "calendarIds": {"cal-sport": True}},
                               "b": {"id": "ok", "title": "B", "start": "2026-12-30T09:00:00", "calendarIds": {"cal-sport": True}}},
                    "update": {"swim#2026-12-07T18:00:00": {"title": "Other"}}, "destroy": ["swim#2026-12-14T18:00:00"]})
    assert r["notCreated"] == {"a": {"type": "invalidProperties", "properties": ["id"]}}
    assert r["created"] == {"b": {"id": "ok"}}
    assert r["notUpdated"] == {"swim#2026-12-07T18:00:00": {"type": "notFound"}}
    assert r["notDestroyed"] == {"swim#2026-12-14T18:00:00": {"type": "notFound"}}
    assert events.get({"ids": ["swim"], "properties": ["title"]})["list"][0]["title"] == "Swimming"


def test_set_calendar_ids_has_to_name_calendars_that_exist_when_there_are_calendars_to_look_at():
    _, events = world()
    r = events.set({"create": {"a": {"title": "A", "start": "2026-12-30T09:00:00", "calendarIds": {"ghost": True}}, "b": {"title": "B", "start": "2026-12-30T09:00:00", "calendarIds": {"cal-sport": True}}},
                    "update": {"dentist": {"calendarIds": {"cal-personal": True, "ghost": True}}, "match": {"calendarIds/cal-personal": True}}})
    assert r["notCreated"] == {"a": {"type": "invalidProperties", "properties": ["calendarIds"]}}
    assert r["notUpdated"] == {"dentist": {"type": "invalidProperties", "properties": ["calendarIds"]}}
    assert list(r["updated"]) == ["match"]
    assert events.get({"ids": ["match"], "properties": ["calendarIds"]})["list"][0]["calendarIds"] == {"cal-sport": True, "cal-personal": True}


def test_set_calendar_ids_is_required_and_a_patch_that_would_leave_it_empty_is_refused_whole():
    _, events = world()
    r = events.set({"create": {"a": {"title": "A", "start": "2026-12-30T09:00:00"}, "b": {"title": "B", "start": "2026-12-30T09:00:00", "calendarIds": {}}},
                    "update": {"match": {"calendarIds/cal-sport": None, "title": "Gone"}, "dentist": {"calendarIds": None}}})
    assert r["notCreated"] == {"a": {"type": "invalidProperties", "properties": ["calendarIds"]}, "b": {"type": "invalidProperties", "properties": ["calendarIds"]}}
    assert r["notUpdated"] == {"match": {"type": "invalidProperties", "properties": ["calendarIds"]}, "dentist": {"type": "invalidProperties", "properties": ["calendarIds"]}}
    assert events.get({"ids": ["match"], "properties": ["title", "calendarIds"]})["list"][0] == {"id": "match", "title": "Match", "calendarIds": {"cal-sport": True}}


def test_set_patches_reach_inside_the_object_and_a_patch_that_makes_it_invalid_is_refused_whole():
    _, events = world()
    r = events.set({"update": {
        "dentist": {"participants/p1/name": "Dr. Vega Sr.", "locations/l1/name": None, "events.sources/0/ref": "zzz", "events.role": "appointment"},
        "trip": {"events.route/1/name": "South Depot"},
        "match": {"relatedTo/other@example.org": {"@type": "Relation", "relation": {"first": True}}},
        "xmas": {"duration": "two days"},
        "swim": {"recurrenceRules/0/frequency": "fortnightly"},
        "shower": {"events.route": [{"name": "Only one"}]},
    }})
    assert list(r["updated"]) == ["dentist", "trip", "match"]
    assert r["notUpdated"] == {
        "xmas": {"type": "invalidProperties", "properties": ["duration"]},
        "swim": {"type": "invalidProperties", "properties": ["recurrenceRules"]},
        "shower": {"type": "invalidProperties", "properties": ["events.route"]},
    }
    dentist = events.get({"ids": ["dentist"]})["list"][0]
    assert dentist["participants"]["p1"]["name"] == "Dr. Vega Sr."
    assert "name" not in dentist["locations"]["l1"]
    assert dentist["events.sources"][0]["ref"] == "zzz"
    assert ContactReference.ids_of(dentist["locations"]["l1"]) == ["clinic"]
    assert events.get({"ids": ["trip"]})["list"][0]["events.route"][1]["name"] == "South Depot"
    assert events.get({"ids": ["swim"], "properties": ["recurrenceRules"]})["list"][0]["recurrenceRules"] == event_of("swim")["recurrenceRules"]
    bad = events.set({"update": {"dentist": {"recurrenceOverrides/2026-12-02T10:00:00/start": "2026-12-02T11:00:00"}, "trip": {"nothing/here": 1}}})
    assert list(bad["notUpdated"]) == ["dentist", "trip"]
    assert bad["notUpdated"]["trip"]["type"] == "invalidPatch"


def test_set_an_event_can_become_recurring_by_a_patch_and_the_next_query_expands_it():
    _, events = world()
    events.set({"update": {"dentist": {"recurrenceRules": [{"@type": "RecurrenceRule", "frequency": "monthly", "count": 3}]}}})
    assert ids(events, {"filter": {**stretch("2026-12-01T00:00:00", "2027-03-01T00:00:00"), "uid": "dentist@example.org"}, "expandRecurrences": True}) == [
        "dentist#2026-12-01T10:00:00", "dentist#2027-01-01T10:00:00", "dentist#2027-02-01T10:00:00"]
    occurrence = events.get({"ids": ["dentist#2027-01-01T10:00:00"], "properties": ["start", "utcStart", "recurrenceId", "recurrenceIdTimeZone", "locations"]})["list"][0]
    assert occurrence["utcStart"] == "2027-01-01T09:00:00Z"
    assert occurrence["recurrenceIdTimeZone"] == "Europe/Madrid"
    assert isinstance(occurrence["locations"], dict)


def test_set_a_rule_with_every_part_of_rfc_5545_is_kept_and_expanded():
    _, events = world()
    rule = {"@type": "RecurrenceRule", "frequency": "monthly", "byDay": [{"day": "mo"}, {"day": "tu"}, {"day": "we"}, {"day": "th"}, {"day": "fr"}], "bySetPosition": [-1], "byHour": [9, 17], "count": 3}
    r = events.set({"update": {"dentist": {"recurrenceRules": [rule]}}})
    assert list(r["updated"]) == ["dentist"]
    assert ids(events, {"filter": {**stretch("2026-12-01T00:00:00", "2027-03-01T00:00:00"), "uid": "dentist@example.org"}, "expandRecurrences": True}) == [
        "dentist#2026-12-01T10:00:00", "dentist#2026-12-31T17:00:00", "dentist#2027-01-29T17:00:00"]


def test_changes_the_state_belongs_to_the_events_an_occurrence_is_never_listed_the_state_of_a_query_is_the_one_of_the_store():
    _, events = world()
    before = events.state
    assert events.query({"filter": {"after": "2026-12-01T00:00:00Z"}})["queryState"] == before
    events.set({"update": {"swim": {"recurrenceOverrides/2026-12-28T18:00:00": {"title": "Last swim"}}}})
    changes = events.changes({"sinceState": before})
    assert [changes["created"], changes["updated"], changes["destroyed"]] == [[], ["swim"], []]
    fails("stateMismatch", events.set, {"ifInState": before, "update": {"swim": {"title": "x"}}})


def test_calendar_set_destroy_a_calendar_with_events_is_refused_unless_its_events_go_too_an_event_in_two_calendars_only_leaves_one():
    calendars, events = world()
    events.set({"update": {"dentist": {"calendarIds/cal-sport": True}}})
    with_events = CalendarStore(dataset("calendars"), events)
    refused = with_events.set({"destroy": ["cal-sport"]})
    assert refused["notDestroyed"] == {"cal-sport": {"type": "calendarHasEvent"}}
    assert refused["destroyed"] == []
    assert len(events.get()["list"]) == 8
    fails("invalidArguments", with_events.set, {"destroy": ["cal-sport"], "onDestroyRemoveEvents": "yes"})

    removed = with_events.set({"destroy": ["cal-sport", "ghost"], "onDestroyRemoveEvents": True})
    assert removed["destroyed"] == ["cal-sport"]
    assert removed["notDestroyed"] == {"ghost": {"type": "notFound"}}
    assert sorted(ids(events)) == ["dentist", "swim", "trip", "xmas"]
    assert events.get({"ids": ["dentist"], "properties": ["calendarIds"]})["list"][0]["calendarIds"] == {"cal-personal": True}
    assert ids(calendars) == ["cal-personal", "cal-sport"], "the other store of calendars is another list"

    # an empty calendar goes without asking
    empty = with_events.set({"create": {"n": {"name": "Empty"}}})
    assert with_events.set({"destroy": [empty["created"]["n"]["id"]]})["destroyed"] == [empty["created"]["n"]["id"]]
