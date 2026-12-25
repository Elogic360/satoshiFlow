"""Ensure the SDK never imports SatoshiFlow internal packages."""

from __future__ import annotations

import ast
import re
from pathlib import Path

SRC_ROOT = Path(__file__).resolve().parents[1] / "src" / "satoshiflow"

FORBIDDEN_IMPORT_PATTERNS = (
    r"^\s*(?:from|import)\s+packages(?:\.database|\.blockchain)",
    r"^\s*(?:from|import)\s+apps(?:\.api)?\b",
    r"^\s*(?:from|import)\s+database\b",
    r"^\s*(?:from|import)\s+blockchain\b",
    r"^\s*from\s+satoshiflow\.(?:database|blockchain)\b",
)

FORBIDDEN_MODULES = {
    "database",
    "blockchain",
    "apps",
}


def _iter_source_files() -> list[Path]:
    return sorted(path for path in SRC_ROOT.rglob("*.py") if path.is_file())


def test_source_files_exist() -> None:
    files = _iter_source_files()
    names = {path.relative_to(SRC_ROOT).as_posix() for path in files}
    for required in [
        "__init__.py",
        "__version__.py",
        "client.py",
        "http.py",
        "errors.py",
        "webhooks.py",
        "types.py",
        "resources/__init__.py",
        "resources/payments.py",
        "resources/checkout.py",
        "resources/webhooks.py",
        "resources/fee_obligations.py",
        "resources/ledger.py",
        "resources/reconciliation.py",
    ]:
        assert required in names


def test_no_imports_of_database_blockchain_or_api_internals() -> None:
    compiled = [re.compile(pattern, re.MULTILINE) for pattern in FORBIDDEN_IMPORT_PATTERNS]
    for path in _iter_source_files():
        source = path.read_text(encoding="utf-8")
        for pattern in compiled:
            assert pattern.search(source) is None, f"{path} contains forbidden import matching {pattern.pattern}"

        tree = ast.parse(source, filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    root = alias.name.split(".")[0]
                    assert root not in FORBIDDEN_MODULES, f"{path} imports {alias.name}"
                    assert "database" not in alias.name
                    assert "blockchain" not in alias.name
            elif isinstance(node, ast.ImportFrom):
                module = node.module or ""
                root = module.split(".")[0]
                if module.startswith("satoshiflow"):
                    continue
                assert root not in FORBIDDEN_MODULES, f"{path} imports from {module}"
                assert "database" not in module
                assert "blockchain" not in module
                assert not module.startswith("apps")


def test_runtime_imports_stay_inside_sdk_or_stdlib() -> None:
    allowed_third_party: set[str] = set()
    stdlib_ok_prefixes = (
        "satoshiflow",
        "typing",
        "urllib",
        "json",
        "hmac",
        "hashlib",
        "time",
        "uuid",
        "re",
        "math",
        "random",
        "os",
        "threading",
        "datetime",
        "__future__",
    )
    for path in _iter_source_files():
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            names: list[str] = []
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.module:
                names = [node.module]
            for name in names:
                root = name.split(".")[0]
                if root in allowed_third_party:
                    continue
                assert name.startswith(stdlib_ok_prefixes) or root in {
                    p.split(".")[0] for p in stdlib_ok_prefixes
                }, f"{path} has unexpected import {name}"
