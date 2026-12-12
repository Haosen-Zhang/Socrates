"""Offline guard tests for the actual UE entry point, with no editor or actors."""
import json
import runpy
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[2] / "apps" / "sidecar" / "src" / "studio" / "unreal_editor.py"


class EditorContract(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / str(uuid.uuid4())
        self.root.mkdir()
        self.script = self.root / "validate.py"
        self.script.write_bytes(SCRIPT.read_bytes())
        (self.root / "SocratesCheck.uproject").write_text("{}")
        (self.root / ".socrates-stage").write_text(self.root.name)
        (self.root / "request.json").write_text(json.dumps({"key": self.root.name}))

    def launch(self, version, directory=None):
        api = SimpleNamespace(
            Paths=SimpleNamespace(project_dir=lambda: str(directory or self.root),
                                  convert_relative_path_to_full=lambda s: s),
            SystemLibrary=SimpleNamespace(get_engine_version=lambda: version),
            log=lambda message: None)
        with patch.dict(sys.modules, {"unreal": api}):
            runpy.run_path(str(self.script))
        return json.loads((self.root / "progress.json").read_text())

    def test_wrong_project_stops_before_loading_config(self):
        with self.assertRaisesRegex(RuntimeError, "wrong_project"):
            self.launch("5.5.1", self.root.parent)
        self.assertFalse((self.root / "progress.json").exists())

    def test_unowned_project_stops_before_import(self):
        (self.root / ".socrates-stage").write_text("other")
        with self.assertRaisesRegex(RuntimeError, "wrong_stage"):
            self.launch("5.5.1")

    def test_wrong_version_and_absent_tools_are_distinct(self):
        self.assertEqual(self.launch("5.6.0")["error"], "version_mismatch")
        self.assertEqual(self.launch("5.5.1")["error"], "tools_missing")


if __name__ == "__main__":
    unittest.main()
