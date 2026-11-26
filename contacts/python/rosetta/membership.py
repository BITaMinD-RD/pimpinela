"""Memberships (Membership.js): only what is needed to read, the walk of the chain of groups."""


def is_loose(membership, loose_roles):
    """Whether it says what something takes part in and not where it is."""
    role = membership.get("roleName")
    return role is not None and role in loose_roles


def reach(memberships, start, direction, loose_roles):
    """It and everything it reaches, going up ('up') or down ('down') through the groups, without the loose ones.

    A circle is not repeated: each one enters once.
    """
    source, target = ("member", "memberOf") if direction == "up" else ("memberOf", "member")
    reached = {start}
    pending = [start]
    while pending:
        node = pending.pop()
        for m in memberships:
            if m.get(source) == node and m.get(target) not in reached and not is_loose(m, loose_roles):
                reached.add(m.get(target))
                pending.append(m.get(target))
    return reached
