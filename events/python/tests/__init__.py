"""The tests import `pimpinela_core` (the package `core/python` of this repository) without it being installed: its folder is added to the search path here, the only place that does it."""
import os
import sys

CORE = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "core", "python"))
if CORE not in sys.path:
    sys.path.insert(0, CORE)
