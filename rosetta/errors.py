class StoreError(Exception):
    """Un fallo de un verbo, con el `type` de JMAP (RFC 8620): `unsupportedFilter`, `anchorNotFound`..."""

    def __init__(self, type, description=None):
        super().__init__(f"{type}: {description}" if description else type)
        self.type = type


def set_error(type, description=None, properties=None):
    """Lo que le pasa a un objeto de un `set` (`notFound`, `invalidProperties`...): no se lanza, vuelve en `notCreated`, `notUpdated` o `notDestroyed`."""
    return {"type": type, **({"description": description} if description else {}), **({"properties": properties} if properties else {})}
