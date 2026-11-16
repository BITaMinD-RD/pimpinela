"""El sobre de JMAP (RFC 8620, 3) sobre un diccionario de almacenes con nombre: el cable de `get`, `query`, `set` y `changes`.

`handle(request, stores, capabilities, guard)` es una funcion pura sobre JSON ya leido: no sabe de HTTP ni de ningun marco. Cada llamada del pedido
`["<tipo>/<verbo>", {args}, "<id de llamada>"]` se contesta en orden con `["<tipo>/<verbo>", {resultado}, id]`, o con `["error", {"type": ...}, id]`;
un fallo de una llamada no para las siguientes. El `<tipo>` es el nombre con que la aplicacion paso el almacen (`entries`, `memberships`...).

Limites a proposito (los dice WIRE.md): sin referencias a resultados anteriores (`#ids`), sin `accountId` (si viene se ignora y no llega al almacen),
sin `createdIds`, sin `sessionState` ni objeto de sesion, ni push ni subida. Los fallos de todo el pedido no son de una llamada: son `RequestError`,
que la capa HTTP vuelve en un 400 con `problem_details`.
Las reglas de cada aplicacion (quien puede tocar que) no son de aqui: van en `guard`.
"""
import json

from .errors import StoreError

VERBS = ("get", "query", "set", "changes")

# Fallos de todo el pedido (RFC 8620, 3.6.1)
NOT_JSON = "urn:ietf:params:jmap:error:notJSON"
NOT_REQUEST = "urn:ietf:params:jmap:error:notRequest"
UNKNOWN_CAPABILITY = "urn:ietf:params:jmap:error:unknownCapability"

# Fallos de una llamada (RFC 8620, 3.6.2)
UNKNOWN_METHOD = "unknownMethod"
INVALID_ARGUMENTS = "invalidArguments"

# Argumento de cuenta que no se usa: no hay cuentas
IGNORED_ARGUMENTS = ("accountId",)


class RequestError(Exception):
    """Un fallo de todo el pedido: `type` es uno de `NOT_JSON`, `NOT_REQUEST` o `UNKNOWN_CAPABILITY`."""

    def __init__(self, type, detail=None):
        super().__init__(f"{type}: {detail}" if detail else type)
        self.type = type
        self.detail = detail


def problem_details(error):
    """El cuerpo de un 400 (RFC 7807, `application/problem+json`) para un `RequestError`."""
    return {"type": error.type, "status": 400, **({"detail": error.detail} if error.detail else {})}


def loads(body):
    """El JSON de un cuerpo (texto o bytes), o `RequestError(NOT_JSON)`."""
    try:
        return json.loads(body)
    except ValueError as error:  # incluye UnicodeDecodeError
        raise RequestError(NOT_JSON, "the body is not valid JSON") from error


def _check_request(request, capabilities):
    if not isinstance(request, dict):
        raise RequestError(NOT_REQUEST, "the request is not an object")
    using, calls = request.get("using"), request.get("methodCalls")
    if not isinstance(using, list) or not using or not all(isinstance(name, str) for name in using):
        raise RequestError(NOT_REQUEST, "`using` must be a non-empty list of texts")
    if not isinstance(calls, list):
        raise RequestError(NOT_REQUEST, "`methodCalls` must be a list")
    unknown = [name for name in using if name not in capabilities]
    if unknown:
        raise RequestError(UNKNOWN_CAPABILITY, f"not accepted: {', '.join(unknown)}")


def _answer(call, stores, guard):
    """La respuesta de una llamada (lo que sea que venga en la lista de llamadas)."""
    well_formed = isinstance(call, list) and len(call) == 3 and isinstance(call[0], str) and isinstance(call[1], dict) and isinstance(call[2], str)
    if not well_formed:
        given = call[2] if isinstance(call, list) and len(call) > 2 and isinstance(call[2], str) else ""
        return ["error", {"type": INVALID_ARGUMENTS}, given]
    name, args, call_id = call
    kind, _, verb = name.partition("/")
    store = stores.get(kind)
    method = getattr(store, verb, None) if verb in VERBS and store is not None else None
    if method is None:
        return ["error", {"type": UNKNOWN_METHOD}, call_id]
    args = {key: value for key, value in args.items() if key not in IGNORED_ARGUMENTS}
    try:
        return [name, method(guard(kind, verb, args)), call_id]
    except StoreError as error:
        return ["error", {"type": error.type}, call_id]


def handle(request, stores, capabilities, guard=lambda kind, verb, args: args):
    """La respuesta `{"methodResponses": [...]}` a un pedido ya leido, sobre `stores` (`{tipo: almacen}`).

    `capabilities`: las que la aplicacion acepta en `using`; ninguna se da por buena aqui. `guard(kind, verb, args) -> args` se llama antes de cada llamada:
    puede cambiar los argumentos o lanzar `StoreError` (`forbidden`...) para vetarla. Lo que no sea `StoreError` sale tal cual: es un fallo de la aplicacion.
    """
    _check_request(request, capabilities)
    return {"methodResponses": [
        _answer(call, stores, guard) for call in request["methodCalls"]
    ]}


class WireStore:
    """Un almacen que habla por el cable: `get`, `query`, `set` y `changes` arman un pedido de una llamada y lo mandan con `send(pedido) -> respuesta`.
    Un `error` vuelve como `StoreError`. Es el cliente de las pruebas: lo que cruza es lo que cruzaria un cliente de verdad."""

    def __init__(self, send, kind, capability):
        self._send, self._kind, self._capability = send, kind, capability
        for verb in VERBS:
            setattr(self, verb, self._caller(verb))

    def _caller(self, verb):
        def call(args=None):
            request = {"using": [self._capability], "methodCalls": [[f"{self._kind}/{verb}", args or {}, "0"]]}
            name, result, _ = self._send(request)["methodResponses"][0]
            if name == "error":
                raise StoreError(result["type"])
            return result
        return call
