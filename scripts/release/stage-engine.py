"""Stage a standalone local service. Run from a clean checkout with frozen dependencies."""
import json
import platform
import shutil
import subprocess
import sys
from pathlib import Path

contents = Path(sys.argv[1]).resolve() / "Contents"
engine = contents / "Resources/engine"
engine.mkdir(parents=True)  # refuse a stale staging tree
binary = contents / "MacOS/bun"
binary.parent.mkdir(exist_ok=True)
shutil.copy2(shutil.which("bun"), binary)
subprocess.run([
    "bun", "build", "apps/sidecar/src/index.ts", "--target=bun", "--env=disable",
    "--external", "@napi-rs/keyring", "--outfile", str(engine / "index.js"),
], check=True)


def include(source, target):
    if source.is_symlink() or not source.is_file():
        raise ValueError(f"Invalid bundle input: {source.name}")
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


# The native addon is platform-specific. Ship only the current ABI, never a node_modules tree.
abi = {("Darwin", "arm64"): "darwin-arm64", ("Darwin", "x86_64"): "darwin-x64",
       ("Linux", "x86_64"): "linux-x64-gnu"}[platform.system(), platform.machine()]
keyring = Path("apps/sidecar/node_modules/@napi-rs/keyring").resolve(strict=True)
package = engine / "node_modules/@napi-rs/keyring"
for name in ("index.js", "package.json", "LICENSE"):
    include(keyring / name, package / name)
native = f"keyring.{abi}.node"
include(keyring.parent / f"keyring-{abi}" / native, package / native)

source = Path("apps/sidecar/src")
for script in ("lantern.py", "scene.py", "unreal_editor.py"):
    include(source / "studio" / script, engine / script)
include(source / "services/fixtures/models-dev-frozen.json", engine / "fixtures/models-dev-frozen.json")
examples = source / "studio/examples"
for filename in json.loads((examples / "atelier.json").read_text())["files"]:
    path = Path(filename)
    if path.is_absolute() or ".." in path.parts:
        raise ValueError("Invalid example path")
    include(examples / "Atelier" / path, engine / "examples/Atelier" / path)

notices = contents / "Resources/Notices"
for notice in [Path("third-party") / name for name in (
    "Bun-1.4.5-LICENSE.md", "DeepSeek-Harness-LICENSE", "RUNTIME-NOTICES.txt", "runtime-license-inventory.json"
)] + [source / "services/fixtures/models-dev-LICENSE.txt", Path("apps/desktop/public/workspace-licenses.txt")]:
    include(notice, notices / notice.name)

if platform.system() == "Darwin":
    metadata = json.loads(subprocess.check_output([
        "cargo", "metadata", "--locked", "--format-version", "1",
        "--manifest-path", "apps/desktop/src-tauri/Cargo.toml", "--filter-platform",
        ("aarch64" if abi == "darwin-arm64" else "x86_64") + "-apple-darwin",
    ]))
    with (notices / "Rust.txt").open("w", encoding="utf-8") as output:
        for crate in metadata["packages"]:
            if not crate["source"]:
                continue
            root = Path(crate["manifest_path"]).parent
            print(crate["name"], crate["version"], crate["license"], crate["repository"], file=output)
            for item in sorted(root.iterdir()):
                if item.is_file() and item.name.upper().startswith(("LICENSE", "NOTICE", "COPYING")):
                    print(item.name, item.read_text(errors="replace"), sep="\n", file=output)
