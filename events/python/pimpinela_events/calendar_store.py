"""The `Calendar` store of the contract of events (`MODEL.md` 2.1, 4): the four verbs of `WritableListStore` over a list of calendars.

`set` takes `onDestroyRemoveEvents` (JMAP Calendars). A calendar that has events cannot be destroyed (`calendarHasEvent`) unless it is true: then the events that are only in it are
destroyed and the others only lose it from their `calendarIds`. For that it needs the store of the events; without it, a calendar is destroyed without looking.
"""
import uuid

from pimpinela_core.errors import StoreError, set_error
from pimpinela_core.writable_list_store import WritableListStore

from .calendar import Calendar
from .conditions import CALENDAR_CONDITIONS, CALENDAR_SORTS


class CalendarStore(WritableListStore):
    def __init__(self, items=(), events=None, new_id=lambda: str(uuid.uuid4()), storage=None):
        """`items`: the calendars. `events`: the store of the events that are in them (an `EventStore`, or a `WireStore` of them)."""
        super().__init__(items, CALENDAR_CONDITIONS, CALENDAR_SORTS, new_id, Calendar.check, storage, Calendar.prepare)
        self._events = events

    def set(self, args=None):
        args = dict(args or {})
        remove_events = args.pop("onDestroyRemoveEvents", False)
        if not isinstance(remove_events, bool):
            raise StoreError("invalidArguments", "onDestroyRemoveEvents")
        events = self._events
        if not events or not args.get("destroy"):
            return super().set(args)

        kept, allowed = {}, []
        for id in args["destroy"]:
            if remove_events or not events.query({"filter": {"inCalendars": [id]}})["ids"]:
                allowed.append(id)
            else:
                kept[id] = set_error("calendarHasEvent")
        result = super().set({**args, "destroy": allowed})
        result["notDestroyed"] = {**kept, **result["notDestroyed"]}
        if remove_events and result["destroyed"]:
            self._remove_from(events, result["destroyed"])
        return result

    @staticmethod
    def _remove_from(events, calendars):
        """`calendars`: the ones that no longer exist. The events that were only in them are destroyed, and the others lose them from `calendarIds`."""
        ids = events.query({"filter": {"inCalendars": calendars}})["ids"]
        if not ids:
            return
        destroy, update = [], {}
        for event in events.get({"ids": ids, "properties": ["calendarIds"]})["list"]:
            gone = [id for id in event["calendarIds"] if id in calendars]
            left = [id for id in event["calendarIds"] if id not in calendars]
            if not left:
                destroy.append(event["id"])
            else:
                update[event["id"]] = {f"calendarIds/{id}": None for id in gone}
        events.set({"update": update, "destroy": destroy})
