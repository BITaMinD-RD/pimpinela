"""The datasets of the compliance cases (`events/spec/compliance/cases.json`, or the file in the variable `EVENTS_CASES`), which the tests of the stores also use."""
import copy
import json
import os

CASES = os.environ.get("EVENTS_CASES") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "spec", "compliance", "cases.json")

with open(CASES, encoding="utf-8") as file:
    DATA = json.load(file)

DATASETS = DATA["datasets"]


def dataset(name):
    """A copy of a dataset, so that a test can change it."""
    return copy.deepcopy(DATASETS[name])
