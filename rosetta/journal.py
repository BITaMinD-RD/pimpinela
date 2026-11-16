"""Lo que ha pasado en una lista desde que se mira, en orden: que id se creo, se cambio o se quito.

De ahi salen el estado de un almacen (`state`: por donde va) y lo que contesta `changes` (RFC 8620, 5.2). Vive en memoria: de un estado de otra vez no sabe
nada (`cannotCalculateChanges`) y quien pregunta lo lee todo de nuevo. Es de la lista: dos almacenes sobre la misma comparten el suyo.
"""
import re
import secrets

from .conditions import is_number
from .errors import StoreError

WHAT = ("created", "updated", "destroyed")


class Journal:
    def __init__(self, token=None):
        self._token = token or secrets.token_hex(4)
        self._log = []

    @property
    def state(self):
        """Cambia con cada cosa que se crea, se cambia o se quita."""
        return f"{self._token}:{len(self._log)}"

    def record(self, ids, what):
        self._log.extend((id, what) for id in ids)

    def since(self, since_state, max_changes=None):
        """Cada id una vez, por como estaba y como queda: lo creado y quitado entre medias no sale. Con `max_changes`, hasta ahi (se cuentan ids)."""
        parts = str(since_state).split(":")
        since = int(parts[1]) if len(parts) > 1 and re.fullmatch(r"\d+", parts[1]) else None
        if parts[0] != self._token or since is None or since > len(self._log):
            raise StoreError("cannotCalculateChanges")
        if max_changes is not None and (not is_number(max_changes) or max_changes != int(max_changes) or max_changes <= 0):
            raise StoreError("invalidArguments", "maxChanges")

        seen = {}
        up_to = since
        while up_to < len(self._log):
            id, what = self._log[up_to]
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
        return {"oldState": str(since_state), "newState": f"{self._token}:{up_to}", "hasMoreChanges": up_to < len(self._log), **result}
