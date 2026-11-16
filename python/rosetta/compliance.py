"""Las pruebas de cumplimiento del contrato (`cases.json`): lee los casos como datos, se los pasa a un almacen y dice cual no contesta lo que debe.

Un caso es para un almacen si lo opcional que pide lo sabe hacer y si los verbos de sus pasos los tiene el almacen (se saca de los propios pasos).
Los que no son para el no se pasan en silencio: salen como `skipped`, con por que.
"""
import copy
import json
import os
import re

from .errors import StoreError

CASES_ENV = "ROSETTA_CASES"
DEFAULT_CASES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "..", "..", "main", "lib", "contacts", "compliance", "cases.json")


def cases_path():
    """El fichero de casos: el de la variable de entorno o el del repositorio vecino."""
    return os.path.normpath(os.environ.get(CASES_ENV) or DEFAULT_CASES)


def load(path=None):
    path = path or cases_path()
    if not os.path.isfile(path):
        raise FileNotFoundError(f"cases.json not found at {path}: set {CASES_ENV} to its path")
    with open(path, encoding="utf-8") as file:
        return json.load(file)


def verbs_of(test_case):
    return {step["verb"] for step in test_case["steps"]}


def skip_reason(test_case, features=None, verbs=None):
    """Por que el caso no es para ese almacen, o None si lo es. Sin decir `features` o `verbs`, lo sabe todo."""
    optional = test_case.get("optional")
    if optional is not None and features is not None and optional not in features:
        return f"needs the optional {optional}"
    missing = sorted(verbs_of(test_case) - set(verbs)) if verbs is not None else []
    return f"needs the verbs {', '.join(missing)}" if missing else None


def run(data, make_store, features=None, verbs=None):
    """Cada caso con su resultado: `{name, status: passed | failed | skipped, error?, reason?}`."""
    results = []
    for test_case in data["cases"]:
        reason = skip_reason(test_case, features, verbs)
        if reason:
            results.append({"name": test_case["name"], "status": "skipped", "reason": reason})
            continue
        try:
            run_case(test_case, make_store, data.get("datasets", {}))
            results.append({"name": test_case["name"], "status": "passed"})
        except Exception as error:
            results.append({"name": test_case["name"], "status": "failed", "error": str(error)})
    return results


def run_case(test_case, make_store, datasets=None):
    """Pasa un caso. Falla con un `AssertionError` que dice el paso que no cumple y por que."""
    items = test_case["items"]
    items = (datasets or {})[items] if isinstance(items, str) else items
    store = make_store(items=copy.deepcopy(items), conditions=test_case["conditions"])
    captured = {}

    for index, step in enumerate(test_case["steps"], start=1):
        verb, expect = step["verb"], step["expect"]
        where = f"step {index} ({verb})"
        try:
            response = getattr(store, verb)(_resolve(step.get("args"), captured))
        except StoreError as error:
            if "error" not in expect:
                raise AssertionError(f"{where}: it failed with {error.type}") from error
            if error.type != expect["error"]:
                raise AssertionError(f"{where}: expected the error {expect['error']}, got {error.type}") from error
            continue
        if "error" in expect:
            raise AssertionError(f"{where}: expected the error {expect['error']}, got an answer {json.dumps(response)}")

        if "response" in expect:
            wrong = _differences(_resolve(expect["response"], captured), response, False, "")
        else:
            wrong = _differences(_resolve(expect["contains"], captured), response, True, "")
        if wrong:
            raise AssertionError(f"{where}: {wrong}; the answer was {json.dumps(response)}")

        for name, path in step.get("capture", {}).items():
            value = response
            for key in path.split("."):
                value = _child(value, key)
            if value is None:
                raise AssertionError(f"{where}: there is nothing at {path} to capture as {name}")
            captured[name] = value


def _child(value, key):
    if isinstance(value, dict):
        return value.get(key)
    if isinstance(value, list) and re.fullmatch(r"\d+", key) and int(key) < len(value):
        return value[int(key)]
    return None


def _placeholder(value):
    """Si es un `{ "$ref": nombre }` o un `{ "$differs": nombre }`."""
    return value if isinstance(value, dict) and ("$ref" in value or "$differs" in value) else None


def _resolve(value, captured):
    """Con cada `$ref` cambiado por lo capturado; en `$differs` el nombre pasa a ser lo capturado, para comparar luego."""
    holder = _placeholder(value)
    if holder is not None:
        name = holder["$ref"] if "$ref" in holder else holder["$differs"]
        if name not in captured:
            raise AssertionError(f"nothing was captured as {name}")
        return copy.deepcopy(captured[name]) if "$ref" in holder else {"$differs": captured[name]}
    if isinstance(value, list):
        return [_resolve(item, captured) for item in value]
    if isinstance(value, dict):
        return {key: _resolve(item, captured) for key, item in value.items()}
    return value


def _same(want, got):
    """Como `Object.is` en lo que hay en JSON: un booleano no es un numero, y un entero vale lo mismo que un decimal igual."""
    if isinstance(want, bool) or isinstance(got, bool):
        return isinstance(want, bool) and isinstance(got, bool) and want == got
    return want == got


def _differences(want, got, partial, at):
    """Donde no coincide, o None si coincide. Con `partial`, en un objeto solo cuentan las claves de `want` (un `{}` es vacio); las listas, enteras."""
    holder = _placeholder(want)
    if holder is not None and "$differs" in holder:
        return None if isinstance(got, str) and got != holder["$differs"] else f"{at or 'answer'} should be a text different from {json.dumps(holder['$differs'])}"
    if isinstance(want, list):
        if not isinstance(got, list) or len(got) != len(want):
            return f"{at or 'answer'} should be a list of {len(want)}"
        return next(filter(None, (_differences(w, g, partial, f"{at}[{i}]") for i, (w, g) in enumerate(zip(want, got)))), None)
    if isinstance(want, dict):
        if not isinstance(got, dict):
            return f"{at or 'answer'} should be an object"
        extra = [key for key in got if key not in want]
        if (not partial or not want) and extra:
            return f"{at or 'answer'} has what it should not: {', '.join(extra)}"
        return next(filter(None, (_differences(want[key], got.get(key), partial, f"{at}.{key}") for key in want)), None)
    return None if _same(want, got) else f"{at or 'answer'} should be {json.dumps(want)}"
