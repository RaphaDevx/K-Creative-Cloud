import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from creative_version import release_version


class VersionTests(unittest.TestCase):
    def tearDown(self):
        release_version.cache_clear()

    def test_source_uses_desktop_version(self):
        root = Path(__file__).resolve().parents[2]
        self.assertEqual(release_version(), json.loads((root / 'desktop/package.json').read_text())['version'])

    def test_frozen_uses_extracted_metadata_not_cwd_or_environment(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'desktop').mkdir()
            (root / 'desktop/package.json').write_text('{"version":"9.8.7"}')
            with patch.object(sys, 'frozen', True, create=True), patch.object(sys, '_MEIPASS', directory, create=True), patch.dict('os.environ', {'K_CREATIVE_VERSION': '0.0.0'}):
                self.assertEqual(release_version(), '9.8.7')

    def test_frozen_missing_or_invalid_metadata_fails_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(sys, 'frozen', True, create=True), patch.object(sys, '_MEIPASS', directory, create=True):
                with self.assertRaises(FileNotFoundError):
                    release_version()
                (Path(directory) / 'desktop').mkdir()
                (Path(directory) / 'desktop/package.json').write_text('{"version":"unknown"}')
                with self.assertRaises(ValueError):
                    release_version()
