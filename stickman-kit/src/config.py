"""Load the JSON config. Nothing here hardcodes a measurement or a color."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config"
OUTPUT = ROOT / "output"


def _load(path):
    with open(path) as f:
        return json.load(f)


def palette():
    return _load(CONFIG / "palette.json")


def skeleton(overrides=None):
    sk = _load(CONFIG / "skeleton.json")
    sk.update(overrides or {})
    return sk


def sheet():
    return _load(CONFIG / "sheet.json")


def character_ids():
    return sorted(p.stem for p in (CONFIG / "characters").glob("*.json"))


def character(char_id):
    return _load(CONFIG / "characters" / f"{char_id}.json")
