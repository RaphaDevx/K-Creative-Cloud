"""Release identity from the desktop metadata bundled by PyInstaller."""
import json
from functools import lru_cache
from pathlib import Path
import re
import sys


@lru_cache(maxsize=1)
def release_version():
    root = Path(sys._MEIPASS) if getattr(sys, 'frozen', False) else Path(__file__).resolve().parents[1]
    metadata = root / 'desktop' / 'package.json'
    version = json.loads(metadata.read_text(encoding='utf-8'))['version']
    if not isinstance(version, str) or not re.fullmatch(r'\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?', version):
        raise ValueError('Invalid bundled desktop release version')
    return version
