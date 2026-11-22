"""A change to an object field by field, like JMAP's `PatchObject` (RFC 8620, 5.3).

Each key is a path inside the object (`name`, `address/postalCode`, `telephone/0/value`; a JSON pointer without the leading slash) and its value, what
stays there; `None` removes the field. The path above has to exist, in a list only an element that is already there is changed and no key can be the
beginning of another. If one fails none is applied.
"""
import copy
import re

from .errors import StoreError


def steps(path):
    """Its steps, with `~1` and `~0` undone."""
    return [step.replace("~1", "/").replace("~0", "~") for step in path.split("/")]


def _is_index(parent, step):
    """Whether it is the place of an element that is already in the list."""
    return isinstance(parent, list) and re.fullmatch(r"0|[1-9]\d*", step) is not None and int(step) < len(parent)


def _child(parent, step):
    if _is_index(parent, step):
        return parent[int(step)]
    return parent.get(step) if isinstance(parent, dict) and step in parent else None


def apply(obj, patch):
    """A copy of `obj` with the change made (`obj` is not touched). Fails with `invalidPatch`."""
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
