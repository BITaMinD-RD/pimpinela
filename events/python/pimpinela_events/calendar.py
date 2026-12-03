"""What a `Calendar` has to be to be stored (`MODEL.md` 2.1): a name, and optionally a description, a CSS colour, a `sortOrder`, `isVisible`, an IANA `timeZone` (the zone in which the
events of the calendar that have none are read) and `sources`. Sharing and rights are not in this draft, so `shareWith` and `myRights` are unknown names; a name with a dot
is somebody's extension and is kept."""
from .zone import Zone


def _text(value):
    return isinstance(value, str)


def _whole(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _source(source):
    return isinstance(source, dict) and isinstance(source.get("provider"), str) and source["provider"] != "" and ("ref" not in source or isinstance(source["ref"], str))


class Calendar:
    # The test of the value of each property, by name
    TYPES = {
        "id": _text,
        "name": lambda value: isinstance(value, str) and value != "",
        "description": _text,
        "color": _text,
        "sortOrder": lambda value: _whole(value) and value >= 0,
        "isVisible": lambda value: isinstance(value, bool),
        "timeZone": lambda value: value is None or Zone.is_known(value),
        "sources": lambda value: isinstance(value, list) and all(_source(source) for source in value),
    }

    @staticmethod
    def check(calendar, before=None):
        """The properties that are wrong in an object about to be stored (with its `id`); `name` if it is missing."""
        if not isinstance(calendar, dict):
            return ["name"]
        wrong = []
        if "name" not in calendar:
            wrong.append("name")
        for name, value in calendar.items():
            if (not Calendar.TYPES[name](value)) if name in Calendar.TYPES else "." not in name:
                if name not in wrong:
                    wrong.append(name)
        if isinstance(calendar.get("id"), str) and "#" in calendar["id"] and "id" not in wrong:
            wrong.append("id")
        return wrong

    @staticmethod
    def prepare(calendar, before=None):
        """What is kept, for an object that passed `check`: a new calendar has `sortOrder` 0 and is visible if it does not say."""
        return {"sortOrder": 0, "isVisible": True, **calendar} if before is None else calendar
