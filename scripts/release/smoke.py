"""Exercise the shipped engine without a checkout, CLI login, API key or network provider."""
import json
import os
import plistlib
import selectors
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

contents = Path(sys.argv[1]).resolve() / "Contents"
engine = contents / "Resources/engine"
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def exercise(home, desktop=False):
    profile = home / "Application Support/test"
    env = {"HOME": str(home), "SOCRATES_DATA_DIR": str(profile), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
           "TMPDIR": str(home), "LANG": "en_US.UTF-8"}
    if desktop:
        name = plistlib.loads((contents / "Info.plist").read_bytes())["CFBundleExecutable"]
        args = [contents / "MacOS" / name]
    else:
        args = [contents / "MacOS/bun", "--no-env-file", "--no-install", "./index.js"]
    process = subprocess.Popen(args, env=env, cwd=home if desktop else engine, stdout=subprocess.PIPE,
                               start_new_session=True)
    try:
        if desktop:
            # The UI owns the handshake. Verify it spawned an independent, working service.
            for _ in range(80):
                if process.poll() is not None:
                    raise RuntimeError("Desktop exited during launch")
                if (profile / "Atelier/models/Suzanne.glb").exists():
                    time.sleep(2)
                    with sqlite3.connect(profile / "socrates.db") as db:
                        assert db.execute("SELECT count(*) FROM studio_sessions").fetchone() == (3,)
                    assert process.poll() is None
                    return
                time.sleep(0.5)
            raise RuntimeError("Desktop did not start packaged service")
        with selectors.DefaultSelector() as selector:
            selector.register(process.stdout, selectors.EVENT_READ)
            assert selector.select(25), "Missing handshake"
            handshake = json.loads(process.stdout.readline())
        assert handshake["protocol"] == "socrates-sidecar/1"
        base = "http://127.0.0.1:" + str(int(handshake["port"]))
        try:
            opener.open(base + "/health", timeout=5)
            raise RuntimeError("Unauthenticated service request accepted")
        except urllib.error.HTTPError as error:
            assert error.code == 401

        def get(path, binary=False):
            req = urllib.request.Request(base + path, headers={
                "Authorization": "Bearer " + handshake["token"], "Origin": "tauri://localhost",
            })
            with opener.open(req, timeout=10) as response:
                return response.read() if binary else json.load(response)

        get("/health")
        workspace, = get("/workspaces")
        assert workspace["label"] == "Atelier"
        sessions = get("/studio/sessions?workspace=" + workspace["id"])
        assert len(sessions) == 3
        for session in sessions:
            detail = get("/studio/" + session["id"])
            assert detail["session"]["roomId"] is None
            assert detail["inherited"][0]["context"] is False
        for ext in ("fbx", "glb"):
            path = "models/Suzanne." + ext
            content = get("/content/workspaces/" + workspace["id"] + "/file?path=" + path, True)
            assert content == (engine / "examples/Atelier" / path).read_bytes()
        with sqlite3.connect(profile / "socrates.db") as db:
            for table in ("providers", "studio_tasks"):
                assert db.execute(f"SELECT count(*) FROM {table}").fetchone() == (0,)
        return [session["id"] for session in sessions]
    finally:
        try:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=6)
        except ProcessLookupError:
            pass
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait()


with tempfile.TemporaryDirectory(prefix="Socrates smoke ") as folder:
    ids = exercise(Path(folder))
    assert ids == exercise(Path(folder)), "Repeated launch changed example conversations"
    print("Service authentication, three conversations, both model previews and restart verified.")
if sys.platform == "darwin":
    with tempfile.TemporaryDirectory(prefix="Desktop smoke ") as folder:
        exercise(Path(folder), desktop=True)
        print("Packaged macOS executable started the bundled service.")
