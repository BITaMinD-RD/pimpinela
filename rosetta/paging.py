"""Los trozos de una busqueda (RFC 8620, 5.5): `position`, `anchor`, `limit` y `calculateTotal` sobre la lista de ids ya en orden.

Lo comparten todos los almacenes: cada uno encuentra y ordena a su manera, y pagina igual.
"""
from .conditions import is_number
from .errors import StoreError


def check(args):
    """Falla con `invalidArguments` si el `limit` no es un entero sin signo."""
    limit = args.get("limit")
    if limit is not None and (not is_number(limit) or limit != int(limit) or limit < 0):
        raise StoreError("invalidArguments", "limit")


def page(ids, args, state):
    """La respuesta de `query`: el trozo de `ids` que se pide, con la posicion y, si se pide, el total."""
    position, anchor = args.get("position", 0), args.get("anchor")
    anchor_offset, limit = args.get("anchorOffset", 0), args.get("limit")
    start = max(0, len(ids) + position) if position < 0 else min(position, len(ids))
    if anchor is not None:
        if anchor not in ids:
            raise StoreError("anchorNotFound")
        start = min(max(0, ids.index(anchor) + anchor_offset), len(ids))
    end = None if limit is None else start + int(limit)
    return {
        "queryState": state,
        "canCalculateChanges": False,
        "position": start,
        "ids": ids[start:end],
        **({"total": len(ids)} if args.get("calculateTotal") else {}),
    }
