"""Un tipo de cosas (las entradas, las pertenencias) al que se le pregunta con los verbos de JMAP (RFC 8620): `get` y `query`.

Este es el de lo que se lee entero, una lista en memoria. Solo lee: `set` y `changes` no estan todavia, y el almacen no los tiene (quien los llame, falla).
Por que se puede ordenar (`sorts`) es un dato, como lo que se puede filtrar (`conditions`): pedir otro es `unsupportedSort` (RFC 8620, 5.5).
"""
import copy
import functools
import secrets

from . import collation, filter as filtering
from .errors import StoreError


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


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
        order = (x > y) - (x < y) if _is_number(x) and _is_number(y) else collation.compare(x, y)
        if order:
            return order if by.get("isAscending", True) is not False else -order
    return 0


class ListStore:
    def __init__(self, items=(), conditions=None, sorts=()):
        self._items = copy.deepcopy(list(items))
        self._conditions = conditions or {}
        self._sorts = tuple(sorts)
        self._token = secrets.token_hex(4)

    @property
    def state(self):
        """Por donde va: como no se escribe, nunca cambia."""
        return f"{self._token}:0"

    def get(self, args=None):
        """Las que tienen esos ids (o todas), enteras o solo con esos campos; las que no existen, en `notFound`."""
        args = args or {}
        ids, properties = args.get("ids"), args.get("properties")
        by_id = {item.get("id"): item for item in self._items}
        found = self._items if ids is None else [by_id[i] for i in ids if i in by_id]

        def pick(item):
            if properties is None:
                return item
            return {name: item[name] for name in ["id", *properties] if name in item}

        return {
            "state": self.state,
            "list": copy.deepcopy([pick(item) for item in found]),
            "notFound": [] if ids is None else [i for i in ids if i not in by_id],
        }

    def query(self, args=None):
        """Los ids de las que cumplen, en orden y por trozos."""
        args = args or {}
        filter, sort = args.get("filter"), args.get("sort")
        position, anchor = args.get("position", 0), args.get("anchor")
        anchor_offset, limit = args.get("anchorOffset", 0), args.get("limit")

        matches = filtering.matcher(filter, self._conditions, self._items)
        if limit is not None and (not _is_number(limit) or limit != int(limit) or limit < 0):
            raise StoreError("invalidArguments", "limit")
        if sort is not None and not (isinstance(sort, list) and all(isinstance(by, dict) and isinstance(by.get("property"), str) for by in sort)):
            raise StoreError("unsupportedSort")
        unsorted = next((by for by in sort or [] if by["property"] not in self._sorts), None)
        if unsorted:
            raise StoreError("unsupportedSort", f"property {unsorted['property']}")

        found = [item for item in self._items if matches(item)]
        if sort:
            found.sort(key=functools.cmp_to_key(lambda a, b: _compare(a, b, sort)))
        ids = [item.get("id") for item in found]

        start = max(0, len(ids) + position) if position < 0 else min(position, len(ids))
        if anchor is not None:
            if anchor not in ids:
                raise StoreError("anchorNotFound")
            start = min(max(0, ids.index(anchor) + anchor_offset), len(ids))
        end = None if limit is None else start + int(limit)
        return {
            "queryState": self.state,
            "canCalculateChanges": False,
            "position": start,
            "ids": ids[start:end],
            **({"total": len(ids)} if args.get("calculateTotal") else {}),
        }
