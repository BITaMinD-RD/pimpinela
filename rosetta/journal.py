"""Lo que ha pasado en una lista desde que se mira, en orden: que id se creo, se cambio o se quito.

De ahi salen el estado de un almacen (`state`: por donde va) y lo que contesta `changes` (RFC 8620, 5.2). Un registro es cualquier cosa con `token`, `length()` y
`records_from(n)` (los `(id, what)` desde el n-esimo): `Journal` lo lleva en memoria y no sabe nada de un estado de otra vez (`cannotCalculateChanges`); el de
una base de datos (`SqlStorage`) sobrevive a un reinicio. `since` es lo mismo para los dos.
"""
import re
import secrets

from .conditions import is_number
from .errors import StoreError

WHAT = ("created", "updated", "destroyed")


def state(log):
    """Cambia con cada cosa que se crea, se cambia o se quita."""
    return f"{log.token}:{log.length()}"


class Journal:
    """El registro en memoria."""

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
    """Cada id una vez, por como estaba y como queda: lo creado y quitado entre medias no sale. Con `max_changes`, hasta ahi (se cuentan ids)."""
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
