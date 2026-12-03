"""What a `CalendarEvent` has to be to be stored (`MODEL.md` 2.2 to 2.4, 3.3): a JSCalendar `Event` with the properties of Pimpinela's `events.` extensions. `check` says which
properties of an object are wrong, `prepare` gives the object to keep, with what the store sets itself.

The types of the properties are data (`TYPES`), one test each; what is not a property of RFC 8984 or of JMAP Calendars and has no dot in its name is refused (a typo is not
silent data), and so is an `events.` name that is not in `TYPES`. A name with a dot of another owner is kept, whatever it holds.
"""
import json
import math
import time

from .duration import Duration
from .local_date_time import LocalDateTime
from .recurrence import Recurrence
from .zone import Zone

_MISSING = object()


def _object(value):
    return isinstance(value, dict)


def _map_of(test):
    """A map by id (or by any key) whose values all pass."""
    return lambda value: _object(value) and all(test(item) for item in value.values())


def _text(value):
    return isinstance(value, str)


def _bool(value):
    return isinstance(value, bool)


def _whole(value):
    return isinstance(value, int) and not isinstance(value, bool)


_flags = _map_of(lambda value: value is True)


def _source(source):
    return _object(source) and isinstance(source.get("provider"), str) and source["provider"] != "" and ("ref" not in source or isinstance(source["ref"], str))


def _rules(value):
    return isinstance(value, list) and all(Recurrence.check(rule) is None for rule in value)


def _json(event, name):
    """What `name` is as JSON text, or a marker that is the same only for what is not there."""
    return json.dumps(event[name], sort_keys=True) if isinstance(event, dict) and name in event else _MISSING


class CalendarEvent:
    # The test of the value of each property the store knows, by name: of RFC 8984 (`Event` and what it shares with `Group`), of JMAP Calendars and of Pimpinela's `events.`
    TYPES = {
        "@type": lambda value: value == "Event",
        "id": _text,
        "uid": lambda value: isinstance(value, str) and value != "",
        "calendarIds": lambda value: _flags(value) and len(value) > 0,
        "prodId": _text,
        "created": lambda value: LocalDateTime.parse_utc(value) is not None,
        "updated": lambda value: LocalDateTime.parse_utc(value) is not None,
        "sequence": lambda value: _whole(value) and value >= 0,
        "method": _text,
        "title": _text,
        "description": _text,
        "descriptionContentType": _text,
        "links": _map_of(_object),
        "locale": _text,
        "keywords": _flags,
        "categories": _flags,
        "color": _text,
        "recurrenceId": lambda value: LocalDateTime.parse(value) is not None,
        "recurrenceIdTimeZone": Zone.is_known,
        "recurrenceRules": _rules,
        "excludedRecurrenceRules": _rules,
        "recurrenceOverrides": lambda value: _map_of(_object)(value) and all(LocalDateTime.parse(key) is not None for key in value),
        "priority": lambda value: _whole(value) and 0 <= value <= 9,
        "freeBusyStatus": lambda value: value in ("free", "busy"),
        "privacy": lambda value: value in ("public", "private", "secret"),
        "replyTo": _map_of(_text),
        "sentBy": _text,
        "participants": _map_of(_object),
        "requestStatus": _text,
        "useDefaultAlerts": _bool,
        "alerts": _map_of(_object),
        "localizations": _map_of(_object),
        "timeZone": lambda value: value is None or Zone.is_known(value),
        "timeZones": _map_of(_object),
        "start": lambda value: LocalDateTime.parse(value) is not None,
        "duration": Duration.is_valid,
        "showWithoutTime": _bool,
        "status": _text,
        "locations": _map_of(_object),
        "virtualLocations": _map_of(_object),
        "relatedTo": _map_of(_object),
        "utcStart": lambda value: LocalDateTime.parse_utc(value) is not None,
        "utcEnd": lambda value: LocalDateTime.parse_utc(value) is not None,
        "baseEventId": _text,
        "isDraft": _bool,
        "mayInviteSelf": _bool,
        "mayInviteOthers": _bool,
        "hideAttendees": _bool,
        "events.end": lambda value: LocalDateTime.parse(value) is not None,
        "events.role": _text,
        "events.type": _text,
        "events.route": lambda value: isinstance(value, list) and len(value) >= 2 and all(_object(place) for place in value),
        "events.sources": lambda value: isinstance(value, list) and all(_source(source) for source in value),
        "events.pinned": _bool,
    }

    # What only the store sets or works out: a client that sends or changes them is refused (`id` is checked by the store of the list, which also refuses it in a patch)
    READ_ONLY = ["created", "updated", "utcStart", "utcEnd", "recurrenceId", "recurrenceIdTimeZone", "baseEventId"]

    # The three that say when, of which at least one has to be there (`MODEL.md` 2.3), in the order errors are listed
    TIME = ["start", "duration", "events.end"]

    # What says that an event repeats, and needs a start
    RECURRENCE = ["recurrenceRules", "excludedRecurrenceRules", "recurrenceOverrides"]

    @staticmethod
    def check(event, before=None, calendars=None):
        """The properties that are wrong in an object about to be stored (with its `id`), in the order of `MODEL.md` 3.3: those that are not valid one by one, in the order they come; then the
        time ones (`start`, `duration`, `events.end`), the recurrence ones and `calendarIds`. Nothing: it can be stored.

        `before`: the one it was, if it is a change. `calendars`: the ids of the calendars that exist, if the store knows them; without them `calendarIds` is only checked to be well made."""
        if not _object(event):
            return ["@type"]
        wrong = {}
        for name, value in event.items():
            if (not CalendarEvent.TYPES[name](value)) if name in CalendarEvent.TYPES else ("." not in name or name.startswith("events.")):
                wrong[name] = True
        if isinstance(event.get("id"), str) and "#" in event["id"]:
            wrong["id"] = True
        for name in CalendarEvent.READ_ONLY:
            if _json(event, name) != _json(before, name):
                wrong[name] = True

        if not any(name in event for name in CalendarEvent.TIME):
            wrong.update((name, True) for name in CalendarEvent.TIME)
        if "start" in event and "events.end" in event:
            wrong["events.end"] = True
        if "start" not in event:
            for name in CalendarEvent.RECURRENCE:
                if isinstance(event.get(name), (list, dict)) and len(event[name]):
                    wrong[name] = True
        if "calendarIds" not in event:
            wrong["calendarIds"] = True
        if calendars is not None and _object(event.get("calendarIds")) and any(id not in calendars for id in event["calendarIds"]):
            wrong["calendarIds"] = True
        return list(wrong)

    @staticmethod
    def prepare(event, before=None, now=None):
        """What is kept, for an object that passed `check`: `@type` and `uid` if they were missing (the `uid` is the `id`), `created` on a new one, `updated` on every write.
        `before`: the one it was, if it is a change. `now`: the time to write as the one of this write (a UTCDateTime); the clock by default."""
        now = now if now is not None else LocalDateTime.format_utc(math.floor(time.time()) * 1000)
        return {"@type": "Event", **event, "uid": event["uid"] if event.get("uid") is not None else event.get("id"), **({"created": now} if before is None else {}), "updated": now}
