"""JMAP's envelope (RFC 8620, 3) over a dictionary of named stores: the wire of `get`, `query`, `set` and `changes`.

`handle(request, stores, capabilities, guard)` is a pure function over JSON already read: it knows nothing about HTTP or any framework. Each call of the request
`["<type>/<verb>", {args}, "<call id>"]` is answered in order with `["<type>/<verb>", {result}, id]`, or with `["error", {"type": ...}, id]`;
a failure of one call does not stop the following ones. The `<type>` is the name under which the application passed the store (`entries`, `memberships`, `CalendarEvent`...).

Limits on purpose (`core/spec/WIRE.md` says them): no references to earlier results (`#ids`), no `accountId` (if it comes it is ignored and does not reach the store),
no `createdIds`, no `sessionState` or session object, no push or upload. Failures of the whole request do not belong to a call: they are `RequestError`,
which the HTTP layer turns into a 400 with `problem_details`.
The rules of each application (who can touch what) are not from here: they go in `guard`.
"""
import json

from .errors import StoreError

VERBS = ("get", "query", "set", "changes")

# Failures of the whole request (RFC 8620, 3.6.1)
NOT_JSON = "urn:ietf:params:jmap:error:notJSON"
NOT_REQUEST = "urn:ietf:params:jmap:error:notRequest"
UNKNOWN_CAPABILITY = "urn:ietf:params:jmap:error:unknownCapability"

# Failures of a call (RFC 8620, 3.6.2)
UNKNOWN_METHOD = "unknownMethod"
INVALID_ARGUMENTS = "invalidArguments"

# Account argument that is not used: there are no accounts
IGNORED_ARGUMENTS = ("accountId",)


class RequestError(Exception):
    """A failure of the whole request: `type` is one of `NOT_JSON`, `NOT_REQUEST` or `UNKNOWN_CAPABILITY`."""

    def __init__(self, type, detail=None):
        super().__init__(f"{type}: {detail}" if detail else type)
        self.type = type
        self.detail = detail


def problem_details(error):
    """The body of a 400 (RFC 7807, `application/problem+json`) for a `RequestError`."""
    return {"type": error.type, "status": 400, **({"detail": error.detail} if error.detail else {})}


def loads(body):
    """The JSON of a body (text or bytes), or `RequestError(NOT_JSON)`."""
    try:
        return json.loads(body)
    except ValueError as error:  # includes UnicodeDecodeError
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
    """The answer of a call (whatever comes in the list of calls)."""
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
    """The answer `{"methodResponses": [...]}` to a request already read, over `stores` (`{type: store}`).

    `capabilities`: those the application accepts in `using`; none is taken as valid here. `guard(kind, verb, args) -> args` is called before each call:
    it can change the arguments or throw `StoreError` (`forbidden`...) to veto it. Anything that is not `StoreError` comes out as it is: it is a failure of the application.
    """
    _check_request(request, capabilities)
    return {"methodResponses": [
        _answer(call, stores, guard) for call in request["methodCalls"]
    ]}


class WireStore:
    """A store that speaks over the wire: `get`, `query`, `set` and `changes` build a request of one call and send it with `send(request) -> response`.
    An `error` comes back as `StoreError`. It is the client of the tests: what crosses is what a real client would cross."""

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
