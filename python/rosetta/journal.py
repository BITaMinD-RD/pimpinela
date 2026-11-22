"""What has happened in a list since it is watched, in order: which id was created, changed or removed.

From here come the state of a store (`state`: where it stands) and what `changes` answers (RFC 8620, 5.2). A record is anything with `token`, `length()` and
`records_from(n)` (the `(id, what)` from the n-th on): `Journal` keeps it in memory and knows nothing about a state from another time (`cannotCalculateChanges`); that of
a database (`SqlStorage`) survives a restart. `since` is the same for both.
"""
import re
import secrets

from .conditions import is_number
from .errors import StoreError

WHAT = ("created", "updated", "destroyed")


def state(log):
    """Changes with each thing that is created, changed or removed."""
    return f"{log.token}:{log.length()}"


class Journal:
    """The record in memory."""

    def __init__(self, token=None):
        self.token = token or secrets.token_hex(4)
        self._log = []

    def length(self):
        return len(self._log)

    def records_from(self, start):
        return self._log[start:]

    def record(self, records):
        self._log.extend(records)


def since(log, since_state, max_changes=None):
    """Each id once, as it was and as it is left: what was created and removed in between does not show up. With `max_changes`, up to there (ids are counted)."""
    parts = str(since_state).split(":")
    start = int(parts[1]) if len(parts) > 1 and re.fullmatch(r"\d+", parts[1]) else None
    if parts[0] != log.token or start is None or start > log.length():
        raise StoreError("cannotCalculateChanges")
    if max_changes is not None and (not is_number(max_changes) or max_changes != int(max_changes) or max_changes <= 0):
        raise StoreError("invalidArguments", "maxChanges")

    seen = {}
    up_to = start
    for id, what in log.records_from(start):
        if id not in seen and max_changes is not None and len(seen) >= max_changes:
            break
        seen[id] = (seen[id][0] if id in seen else what, what)
        up_to += 1

    result = {name: [] for name in WHAT}
    for id, (first, last) in seen.items():
        was, is_now = first != "created", last != "destroyed"
        if was and is_now:
            result["updated"].append(id)
        elif is_now:
            result["created"].append(id)
        elif was:
            result["destroyed"].append(id)
    return {"oldState": str(since_state), "newState": f"{log.token}:{up_to}", "hasMoreChanges": up_to < log.length(), **result}
