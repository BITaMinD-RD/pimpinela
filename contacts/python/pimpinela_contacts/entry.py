"""What is known about an entry (OrganizationsEntry.js) and is needed to search."""


def is_active(entry):
    """Saying nothing, it can sign in: it is the only place of that default value."""
    return entry.get("active") is not False


def account_key(user_name):
    """What a user name is compared by: without spaces at the sides and without capitals."""
    return "" if user_name is None else str(user_name).strip().lower()
