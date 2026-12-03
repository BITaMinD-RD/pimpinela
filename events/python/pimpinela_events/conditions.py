"""What can be asked about an event and about a calendar when searching (`ListStore.query`), as data (`MODEL.md` 3.2): each condition by its name and what it checks. The
names JMAP Calendars has are the same here and mean the same (`uid`, `inCalendars`, `after`, `before`, `text`, `title`, `description`, `location`); the others are from here: `role`, `type`, `parent`,
`source`, `place`, `participant`. The fields that can be sorted by are data too (`EVENT_SORTS`, `CALENDAR_SORTS`); one that is not there is `unsupportedSort`.

The conditions look at a **row** that `EventStore` makes of each event (or of each of its occurrences when they are expanded): the event as it is stored plus `@zone` (where its
zoneless times are read), `@span` (its place in time, `Times.span`), `@baseId` (the id of the event, when the row is an occurrence) and, for a recurring event that is not expanded,
`@recurring`. `after` and `before` are not here: the query joins them into `@stretch` (`stretch.py`).
"""
from pimpinela_core.errors import StoreError
from pimpinela_core.filter import has_text

from .contact_reference import ContactReference
from .stretch import Stretch


def _text(value, name):
    if not isinstance(value, str):
        raise StoreError("invalidArguments", name)
    return value


def _dict(value):
    return value if isinstance(value, dict) else {}


def _place_names(row):
    """The names of the places of an event."""
    return [place.get("name") if isinstance(place, dict) else None for place in _dict(row.get("locations")).values()]


def _participant_names(row):
    """The names of the participants of an event."""
    return [person.get("name") if isinstance(person, dict) else None for person in _dict(row.get("participants")).values()]


def _string(value):
    """What `String(value)` of JavaScript says of what is in JSON, so that a `ref` of 5 finds the text "5"."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if value is None:
        return "null"
    return str(int(value)) if isinstance(value, float) and value.is_integer() else str(value)


def _source(sources, value):
    if not isinstance(value, dict):
        raise StoreError("invalidArguments", "source")
    provider, ref = value.get("provider"), value.get("ref")
    return any(isinstance(s, dict) and s.get("provider") == provider and (ref is None or _string(s.get("ref")) == _string(ref)) for s in sources or [])


def _in_calendars(row, ids):
    if not isinstance(ids, list):
        raise StoreError("invalidArguments", "inCalendars")
    calendar_ids = _dict(row.get("calendarIds"))
    return any(isinstance(id, str) and calendar_ids.get(id) is True for id in ids)


def _parent(row, uid):
    related = _dict(row.get("relatedTo"))
    return isinstance(uid, str) and uid in related and _dict(_dict(related[uid]).get("relation")).get("parent") is True


EVENT_CONDITIONS = {
    # The `uid` of the event, or its id: the id of the event, not of the occurrence
    "uid": lambda row, uid: row.get("uid") == uid or row.get("@baseId") == uid,
    "inCalendars": _in_calendars,
    Stretch.CONDITION: lambda row, bounds: Stretch.matches(row, bounds),
    "text": lambda row, query: has_text([row.get("title"), row.get("description"), *_place_names(row), *_participant_names(row)], _text(query, "text")),
    "title": lambda row, query: has_text([row.get("title")], _text(query, "title")),
    "description": lambda row, query: has_text([row.get("description")], _text(query, "description")),
    "location": lambda row, query: has_text(_place_names(row), _text(query, "location")),

    # From here
    "role": lambda row, role: row.get("events.role") == role,
    # The kind of event, by the name of its schema.org type (`SportsEvent`, `SocialEvent`...)
    "type": lambda row, type: row.get("events.type") == type,
    # The members of a group: `relatedTo` has the uid of the group with `relation.parent`
    "parent": _parent,
    # `{provider, ref?}`: what that provider knows and, with `ref`, what has that id there
    "source": lambda row, value: _source(row.get("events.sources"), value),
    # The id of an entry of contacts that a `Location` or an entry of the `events.route` refers to (`ContactReference`)
    "place": lambda row, entry_id: ContactReference.includes(row.get("locations"), entry_id) or ContactReference.includes(row.get("events.route"), entry_id),
    "participant": lambda row, entry_id: ContactReference.includes(row.get("participants"), entry_id),
}

# The fields of an event that can be sorted by: `start` is the instant it begins (the one it ends at, if that is all it has), and what has none, the floating ones, goes last in both directions
EVENT_SORTS = ("start", "uid", "title", "updated")

# Where in a row the value of each sort is (the one of `start` is the number `EventStore` puts there)
EVENT_SORT_FIELDS = {"start": "@sort", "uid": "uid", "title": "title", "updated": "updated"}


def _is_visible(calendar, yes):
    visible = calendar.get("isVisible")
    return isinstance(yes, bool) and (True if visible is None else visible) is yes


CALENDAR_CONDITIONS = {
    "uid": lambda calendar, id: calendar.get("id") == id,
    "name": lambda calendar, query: has_text([calendar.get("name")], _text(query, "name")),
    "isVisible": _is_visible,
    "source": lambda calendar, value: _source(calendar.get("sources"), value),
}

CALENDAR_SORTS = ("sortOrder", "name")
