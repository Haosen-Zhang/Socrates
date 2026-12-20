"""Reject credential files and common credential formats without echoing their contents."""
import hashlib
import os
import re
import subprocess
import sys
from pathlib import Path

BLOCKED = re.compile(
    r"^(\.env(?:\..*)?|auth\.json|credentials(?:\..*)?|config\.toml|\.npmrc|\.netrc|"
    r"id_(?:rsa|ed25519|ecdsa)|.+\.(?:pem|key|p8|p12|pfx|mobileprovision|keychain-db|"
    r"(?:sqlite3?|db)(?:-.+|\.backup-.+)?))$", re.I
)
RULES = {
    "provider key": rb"(?<![a-zA-Z0-9])(?:sk-(?:proj-|ant-|or-|svcacct-)?[a-zA-Z0-9_-]{24,}|AIza[\w-]{35}|xai-[\w-]{32,}|gsk_[\w-]{32,}|hf_[\w-]{30,})",
    "access token": rb"(?:gh[pousr]_[a-zA-Z0-9]{36,}|github_pat_[\w]{50,}|(?:AKIA|ASIA)[A-Z0-9]{16}|ya29\.[\w-]{30,}|xox[baprs]-[\w-]{24,})",
    "private key": rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\r\n]+[A-Za-z0-9/+]{20}",
    "credential literal": rb"""(?i)(?:api[_-]?key|access[_-]?token|client[_-]?secret|refresh[_-]?token|password)["']?\s*[:=]\s*["'][a-z0-9_+./=-]{22,}["']""",
    "bearer": rb"(?i)\bBearer [a-z0-9_./+=-]{30,}",
}
PATTERNS = {label: re.compile(expr) for label, expr in RULES.items()}


# Exact synthetic redaction / offline test inputs only. Each other match, even
# in the same test file, is rejected. There are no exceptions for app bundles.
TEST_INPUTS = {
    "apps/sidecar/src/security/redaction.test.ts": {
        "457643f44d19aed85fd756aa50cc0cd6b57376d4e8f5a72f9f85972a522002a3",
        "ba20eef0dcd2c4b8852c877160724cfc4f8e966d2e70bafaa8233af3a9314bf4",
    },
    "apps/sidecar/src/services/agent-lifecycle.test.ts": {
        "b7911ff311bde067ba581413ac6c43995b0af66327816f289bf628d0c3a7ec2d",
    },
    "apps/sidecar/src/services/cost-flow-fixture.ts": {
        "ab2406269594f9b3c2989e5c47f98457a27b4aaf2fd994f73b70a276894c77b4",
    },
}


def check(path, source=False):
    if BLOCKED.fullmatch(path.name):
        return "configuration or credential file"
    if path.is_symlink() or not path.is_file():
        return "unexpected link or missing file"
    with path.open("rb") as stream:
        tail = b""
        while chunk := stream.read(2**20):
            data = tail + chunk
            for label, pattern in PATTERNS.items():
                for match in pattern.finditer(data):
                    if source and hashlib.sha256(match.group()).hexdigest() in TEST_INPUTS.get(path.as_posix(), ()):
                        continue
                    return label
            tail = data[-4096:]


def main():
    if len(sys.argv) == 1:
        files = [Path(os.fsdecode(name)) for name in subprocess.check_output(["git", "ls-files", "-z"]).split(b"\0") if name]
    else:
        root = Path(sys.argv[1])
        files = [p for p in root.rglob("*") if p.is_symlink() or not p.is_dir()]
    if not files:
        raise SystemExit("Nothing to scan")
    errors = 0
    for path in files:
        reason = check(path, source=len(sys.argv) == 1)
        if reason:
            print(f"Blocked {path}: {reason}", file=sys.stderr)
            errors += 1
    print(f"Scanned {len(files)} files, {errors} blocked")
    return int(errors > 0)


if __name__ == "__main__":
    sys.exit(main())
