"""The chunks of a search (RFC 8620, 5.5): `position`, `anchor`, `limit` and `calculateTotal` over the list of ids already in order.

All stores share it: each one finds and sorts in its own way, and pages the same.
"""
from .conditions import is_number
from .errors import StoreError


def check(args):
    """Fails with `invalidArguments` if `limit` is not an unsigned integer."""
    limit = args.get("limit")
    if limit is not None and (not is_number(limit) or limit != int(limit) or limit < 0):
        raise StoreError("invalidArguments", "limit")


def page(ids, args, state):
    """The answer of `query`: the chunk of `ids` that is asked for, with the position and, if asked, the total."""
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
