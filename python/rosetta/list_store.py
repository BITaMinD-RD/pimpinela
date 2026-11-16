"""Un tipo de cosas (las entradas, las pertenencias) al que se le pregunta con los verbos de JMAP (RFC 8620): `get` y `query`.

Este es el de lo que se lee entero, una lista en memoria (o lo que de el `storage`, ver `storage.py`). Solo lee: el que escribe (`set` y `changes`) es `WritableListStore`, que parte de este.
Por que se puede ordenar (`sorts`) es un dato, como lo que se puede filtrar (`conditions`): pedir otro es `unsupportedSort` (RFC 8620, 5.5).
"""
import copy
import functools

from . import collation, filter as filtering, paging
from .conditions import is_number
from .errors import StoreError
from .storage import MemoryStorage


def _compare(a, b, sort):
    """Lo que no dice el campo va detras en las dos direcciones; los numeros, como numeros; lo demas, como texto."""
    for by in sort:
        x, y = a.get(by["property"]), b.get(by["property"])
        if x is None and y is None:
            continue
        if x is None:
            return 1
        if y is None:
            return -1
        order = (x > y) - (x < y) if is_number(x) and is_number(y) else collation.compare(x, y)
        if order:
            return order if by.get("isAscending", True) is not False else -order
    return 0


class ListStore:
    def __init__(self, items=(), conditions=None, sorts=(), storage=None):
        self._storage = MemoryStorage(items) if storage is None else storage
        self._conditions = conditions or {}
        self._sorts = tuple(sorts)

    @property
    def state(self):
        """Por donde va: cambia con cada cosa que se crea, se cambia o se quita."""
        return self._storage.state

    def get(self, args=None):
        """Las que tienen esos ids (o todas), enteras o solo con esos campos; las que no existen, en `notFound`."""
        args = args or {}
        ids, properties = args.get("ids"), args.get("properties")
        state, items = self.state, self._storage.items()
        by_id = {item.get("id"): item for item in items}
        found = items if ids is None else [by_id[i] for i in ids if i in by_id]

        def pick(item):
            if properties is None:
                return item
            return {name: item[name] for name in ["id", *properties] if name in item}

        return {
            "state": state,
            "list": copy.deepcopy([pick(item) for item in found]),
            "notFound": [] if ids is None else [i for i in ids if i not in by_id],
        }

    def query(self, args=None):
        """Los ids de las que cumplen, en orden y por trozos."""
        args = args or {}
        filter, sort = args.get("filter"), args.get("sort")

        state, items = self.state, self._storage.items()
        matches = filtering.matcher(filter, self._conditions, items)
        paging.check(args)
        if sort is not None and not (isinstance(sort, list) and all(isinstance(by, dict) and isinstance(by.get("property"), str) for by in sort)):
            raise StoreError("unsupportedSort")
        unsorted = next((by for by in sort or [] if by["property"] not in self._sorts), None)
        if unsorted:
            raise StoreError("unsupportedSort", f"property {unsorted['property']}")

        found = [item for item in items if matches(item)]
        if sort:
            found.sort(key=functools.cmp_to_key(lambda a, b: _compare(a, b, sort)))
        ids = [item.get("id") for item in found]
        return paging.page(ids, args, state)
