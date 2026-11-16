"""El almacen de lista que tambien escribe: `set` y `changes` de JMAP (RFC 8620, 5.3 y 5.2), sobre lo que ya sabe leer `ListStore`.

Como en JMAP, no hay transaccion de varios objetos: en un `set` unos entran y otros no (`notCreated`, `notUpdated` y `notDestroyed` dicen por que) y ninguno
queda a medias. El estado es de la lista entera, no de cada objeto: `ifInState` falla si ha cambiado cualquier cosa. Lo que ha ido cambiando lo lleva su
`Journal` (o, en una base de datos, el suyo).
Un id en `create` se respeta si viene, pero quien crea debe usar el que vuelve en `created`. Un id en `update` y en `destroy` a la vez: el cambio no se hace
(`willDestroy`) y el borrado si.
"""
import copy
import uuid

from . import journal, patch as patching
from .errors import StoreError, set_error
from .list_store import ListStore


class WritableListStore(ListStore):
    def __init__(self, items=(), conditions=None, sorts=(), new_id=lambda: str(uuid.uuid4()), check=lambda item: [], storage=None):
        """`new_id`: el id de lo que se crea sin el; `check`: los campos que estan mal de un objeto que se va a guardar (ninguno, vale)."""
        super().__init__(items, conditions, sorts, storage)
        self._new_id = new_id
        self._check = check

    def set(self, args=None):
        """Crea, cambia y quita en una vuelta. Cada objeto por separado: el que no puede vuelve con su porque y los demas siguen."""
        args = args or {}
        with self._storage.atomic():
            return self._set(args)

    def _set(self, args):
        if_in_state = args.get("ifInState")
        old_state = self.state
        if if_in_state is not None and if_in_state != old_state:
            raise StoreError("stateMismatch")
        result = {"oldState": old_state, "created": {}, "updated": {}, "destroyed": [], "notCreated": {}, "notUpdated": {}, "notDestroyed": {}}
        by_id = {item.get("id"): item for item in self._storage.items()}

        for name, given in (args.get("create") or {}).items():
            obj = {**copy.deepcopy(given), "id": given.get("id") if given.get("id") is not None else self._new_id()}
            wrong = ["id"] if obj["id"] in by_id else self._check(obj)
            if wrong:
                result["notCreated"][name] = set_error("invalidProperties", properties=wrong)
                continue
            by_id[obj["id"]] = obj
            result["created"][name] = {"id": obj["id"]}

        dying = set(args.get("destroy") or [])
        for id, change in (args.get("update") or {}).items():
            if id in dying:
                result["notUpdated"][id] = set_error("willDestroy")
            elif id not in by_id:
                result["notUpdated"][id] = set_error("notFound")
            else:
                try:
                    changed = patching.apply(by_id[id], change)
                except StoreError as error:
                    result["notUpdated"][id] = set_error(error.type, str(error))
                    continue
                wrong = ["id"] if changed.get("id") != id else self._check(changed)
                if wrong:
                    result["notUpdated"][id] = set_error("invalidProperties", properties=wrong)
                    continue
                by_id[id] = changed
                result["updated"][id] = None

        for id in args.get("destroy") or []:
            if by_id.pop(id, None) is None:
                result["notDestroyed"][id] = set_error("notFound")
            else:
                result["destroyed"].append(id)

        created = [made["id"] for made in result["created"].values()]
        records = [(id, what) for what, ids in (("created", created), ("updated", result["updated"]), ("destroyed", result["destroyed"])) for id in ids]
        put = {id: by_id[id] for id in [*created, *result["updated"]] if id in by_id}
        self._storage.commit(put, result["destroyed"], records)
        return {**result, "newState": self.state}

    def changes(self, args):
        """Que se ha creado, cambiado y quitado desde un estado (`sinceState`, y `maxChanges` si se quiere por trozos)."""
        return journal.since(self._storage.log, args.get("sinceState"), args.get("maxChanges"))
