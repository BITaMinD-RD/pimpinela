class StoreError(Exception):
    """A failure of a verb, with the JMAP `type` (RFC 8620): `unsupportedFilter`, `anchorNotFound`..."""

    def __init__(self, type, description=None):
        super().__init__(f"{type}: {description}" if description else type)
        self.type = type


def set_error(type, description=None, properties=None):
    """What happens to an object of a `set` (`notFound`, `invalidProperties`...): it is not thrown, it comes back in `notCreated`, `notUpdated` or `notDestroyed`."""
    return {"type": type, **({"description": description} if description else {}), **({"properties": properties} if properties else {})}
