"""Configure sys.path so Python tests resolve desktop modules and sibling test helpers."""

import sys
from pathlib import Path

_TESTS_DIR = Path(__file__).resolve().parent
_DESKTOP_DIR = _TESTS_DIR.parents[1] / "desktop"

for _entry in (_TESTS_DIR, _DESKTOP_DIR):
    _text = str(_entry)
    if _text not in sys.path:
        sys.path.insert(0, _text)
