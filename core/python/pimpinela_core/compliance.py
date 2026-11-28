"""The compliance tests of the contract (`cases.json`, format in `core/spec/compliance/README.md`): it reads the cases as data, passes them to a store and says which one does not answer what it should.

A case is for a store if the optional things it asks for the store can do and if the verbs of its steps are ones the store has (taken from the steps themselves).
Those that are not for it are not passed silently: they come out as `skipped`, with why.
"""
import copy
import json
import os
import re

from .errors import StoreError

CASES_ENV = "ROSETTA_CASES"


def cases_path(default=None):
    """The file of cases: the one in the environment variable, which wins, or the `default` that the package gives (its own `spec/compliance/cases.json`)."""
    path = os.environ.get(CASES_ENV) or default
    if not path:
        raise FileNotFoundError(f"no cases.json: give its path or set {CASES_ENV}")
    return os.path.normpath(path)


def load(default=None):
    path = cases_path(default)
    if not os.path.isfile(path):
        raise FileNotFoundError(f"cases.json not found at {path}: set {CASES_ENV} to its path")
    with open(path, encoding="utf-8") as file:
        return json.load(file)


def verbs_of(test_case):
    return {step["verb"] for step in test_case["steps"]}


def skip_reason(test_case, features=None, verbs=None):
    """Why the case is not for that store, or None if it is. Without `features` or `verbs`, it knows everything."""
    optional = test_case.get("optional")
    if optional is not None and features is not None and optional not in features:
        return f"needs the optional {optional}"
    missing = sorted(verbs_of(test_case) - set(verbs)) if verbs is not None else []
    return f"needs the verbs {', '.join(missing)}" if missing else None


def run(data, make_store, features=None, verbs=None):
    """Each case with its result: `{name, status: passed | failed | skipped, error?, reason?}`."""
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
    """Passes a case. Fails with an `AssertionError` that says the step that is not met and why."""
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
    """Whether it is a `{ "$ref": name }` or a `{ "$differs": name }`."""
    return value if isinstance(value, dict) and ("$ref" in value or "$differs" in value) else None


def _resolve(value, captured):
    """With each `$ref` replaced by what was captured; in `$differs` the name becomes what was captured, to compare later."""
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
    """Like `Object.is` on what is in JSON: a boolean is not a number, and an integer is worth the same as an equal decimal."""
    if isinstance(want, bool) or isinstance(got, bool):
        return isinstance(want, bool) and isinstance(got, bool) and want == got
    return want == got


def _differences(want, got, partial, at):
    """Where it does not match, or None if it does. With `partial`, in an object only the keys of `want` count (a `{}` is empty); lists, whole."""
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
