"""Pertenencias (Membership.js): solo lo que hace falta para leer, el recorrido de la cadena de grupos."""


def is_loose(membership, loose_roles):
    """Si dice en que participa algo y no donde esta."""
    role = membership.get("roleName")
    return role is not None and role in loose_roles


def reach(memberships, start, direction, loose_roles):
    """El y todo lo que alcanza, subiendo ('up') o bajando ('down') por los grupos, sin las sueltas.

    Un circulo no se repite: cada uno entra una vez.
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
