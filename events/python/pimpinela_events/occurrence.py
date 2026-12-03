"""One time of a recurring event, addressed by an occurrence id: the id of the event, a `#`, and the recurrence id (`swim#2026-12-21T18:00:00`, `MODEL.md` 2.5). Occurrences are never
stored: they are made from the event when they are asked for, by `get` of their id or by `query` with `expandRecurrences`."""
from pimpinela_core import patch as patching

from .local_date_time import LocalDateTime
from .recurrence import Recurrence


class Occurrence:
    @staticmethod
    def id_of(event_id, recurrence_id):
        return f"{event_id}#{recurrence_id}"

    @staticmethod
    def split(id):
        """The two parts of an occurrence id as `{"eventId", "recurrenceId"}`; `None` if it is not one (no `#`, or what follows is not a LocalDateTime)."""
        if not isinstance(id, str):
            return None
        at = id.rfind("#")
        if at <= 0 or LocalDateTime.parse(id[at + 1:]) is None:
            return None
        return {"eventId": id[:at], "recurrenceId": id[at + 1:]}

    @staticmethod
    def make(event, recurrence_id):
        """The event as one of its times: the rules out, the overrides of that time in, the recurrence id and the id of the occurrence in. Its `id` is the occurrence id and its `uid` is the one of the
        event; its `start` is the recurrence id unless the override moves it. Fails with `invalidPatch` if the override of that time is not a patch that can be applied."""
        rest = {key: value for key, value in event.items() if key not in ("recurrenceRules", "excludedRecurrenceRules", "recurrenceOverrides")}
        override = (event.get("recurrenceOverrides") or {}).get(recurrence_id) or {}
        patch = {key: value for key, value in override.items() if key != "excluded"}
        occurrence = patching.apply({**rest, "start": recurrence_id}, patch)
        return {
            **occurrence,
            "id": Occurrence.id_of(event["id"], recurrence_id),
            **({"uid": event["uid"]} if "uid" in event else {}),
            "baseEventId": event["id"],
            "recurrenceId": recurrence_id,
            **({"recurrenceIdTimeZone": event["timeZone"]} if isinstance(event.get("timeZone"), str) else {}),
        }

    @staticmethod
    def of(event, recurrence_id):
        """The occurrence of that time; `None` if the event has no such time (the rules do not give it, or it is excluded)."""
        if not event.get("start") or not Recurrence.is_recurring(event):
            return None
        wall = LocalDateTime.parse(recurrence_id)
        if wall is None or recurrence_id not in Recurrence.ids(event, {"from": wall, "to": wall}):
            return None
        return Occurrence.make(event, recurrence_id)
