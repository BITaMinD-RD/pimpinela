class StoreError(Exception):
    """Un fallo de un verbo, con el `type` de JMAP (RFC 8620): `unsupportedFilter`, `anchorNotFound`..."""

    def __init__(self, type, description=None):
        super().__init__(f"{type}: {description}" if description else type)
        self.type = type
