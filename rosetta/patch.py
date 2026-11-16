"""Un cambio a un objeto campo a campo, como el `PatchObject` de JMAP (RFC 8620, 5.3).

Cada clave es un camino dentro del objeto (`name`, `address/postalCode`, `telephone/0/value`; un puntero JSON sin la barra del principio) y su valor, lo que
queda ahi; `None` quita el campo. El camino de arriba tiene que existir, en una lista solo se cambia un elemento que ya esta y ninguna clave puede ser el
principio de otra. Si una falla no se aplica ninguna.
"""
import copy
import re

from .errors import StoreError


def steps(path):
    """Sus pasos, con `~1` y `~0` deshechos."""
    return [step.replace("~1", "/").replace("~0", "~") for step in path.split("/")]


def _is_index(parent, step):
    """Si es el sitio de un elemento que ya esta en la lista."""
    return isinstance(parent, list) and re.fullmatch(r"0|[1-9]\d*", step) is not None and int(step) < len(parent)


def _child(parent, step):
    if _is_index(parent, step):
        return parent[int(step)]
    return parent.get(step) if isinstance(parent, dict) and step in parent else None


def apply(obj, patch):
    """Una copia de `obj` con el cambio hecho (`obj` no se toca). Falla con `invalidPatch`."""
    paths = list(patch)
    clash = next((path for path in paths if any(other != path and other.startswith(f"{path}/") for other in paths)), None)
    if clash is not None:
        raise StoreError("invalidPatch", f'"{clash}" is the start of another path')

    result = copy.deepcopy(obj)
    for path in paths:
        *parents, last = steps(path)
        parent = result
        for step in parents:
            parent = _child(parent, step)
            if not isinstance(parent, (dict, list)):
                raise StoreError("invalidPatch", f'"{path}": its parent does not exist')
        value = patch[path]
        if isinstance(parent, list):
            if not _is_index(parent, last) or value is None:
                raise StoreError("invalidPatch", f'"{path}": a list is changed whole, or one item that is already there')
            parent[int(last)] = copy.deepcopy(value)
        elif value is None:
            parent.pop(last, None)
        else:
            parent[last] = copy.deepcopy(value)
    return result
