"""The checks on values that the stores share."""
import math


def is_number(value):
    """A finite number: not a boolean, not `nan` or infinity."""
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
