#!/usr/bin/env python3
"""
Sync Lean 4 declarations and milestones from FormalCommons/symplectic-geometry
into data/lean-index.json.

This script is strictly an optional enrichment step: SGproject never requires
the Lean repository to be present at build time.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "tex"
DATA_DIR = ROOT / "data"
DEFAULT_CACHE = ROOT / ".cache" / "fc-symplectic-geometry"
REPO_URL = "https://github.com/FormalCommons/symplectic-geometry.git"
GITHUB_BLOB_BASE = "https://github.com/FormalCommons/symplectic-geometry/blob"

DECL_RE = re.compile(
    r"^(?:@\[.*?\]\s*)*(?:noncomputable\s+|protected\s+|private\s+|local\s+)*"
    r"(theorem|lemma|def|structure|abbrev|inductive|class)\s+([^\s({:\[]+)"
)
TOP_LEVEL_BOUNDARY_RE = re.compile(
    r"^(?:@\[|/--|/-!|theorem\s|lemma\s|def\s|structure\s|abbrev\s|inductive\s|class\s|"
    r"noncomputable\s|protected\s|private\s|instance\s|namespace\s|end\s|section\s|variable\s|open\s)"
)
LEAN_REF_RE = re.compile(r"\\lean\{([^}]+)\}")


def collect_referenced_lean_keys() -> list[str]:
    keys: list[str] = []
    seen: set[str] = set()
    for tex_file in sorted((TEX_DIR / "chapters").glob("*.tex")):
        text = tex_file.read_text(encoding="utf-8")
        for m in LEAN_REF_RE.finditer(text):
            k = m.group(1).strip()
            if k not in seen:
                seen.add(k)
                keys.append(k)
    return keys


def ensure_repo(repo_path: pathlib.Path | None, fetch: bool) -> pathlib.Path:
    if repo_path is not None:
        if not repo_path.exists():
            raise FileNotFoundError(f"Lean repo path does not exist: {repo_path}")
        return repo_path
    if fetch:
        DEFAULT_CACHE.parent.mkdir(parents=True, exist_ok=True)
        if (DEFAULT_CACHE / ".git").exists():
            subprocess.run(["git", "-C", str(DEFAULT_CACHE), "pull", "--ff-only"], check=True)
        else:
            subprocess.run(["git", "clone", "--depth", "1", REPO_URL, str(DEFAULT_CACHE)], check=True)
        return DEFAULT_CACHE
    if (DEFAULT_CACHE / ".git").exists():
        return DEFAULT_CACHE
    raise FileNotFoundError(
        "No Lean repo found. Pass --repo /path/to/symplectic-geometry or --fetch."
    )


def get_commit_sha(repo: pathlib.Path) -> str:
    try:
        out = subprocess.check_output(
            ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
        ).strip()
        return out
    except Exception:
        return "main"


def strip_lean_comments(code: str) -> str:
    # Remove block comments /- ... -/ (non-nested approximation sufficient for sorry scan)
    no_block = re.sub(r"/-.*?-/", "", code, flags=re.S)
    no_line = re.sub(r"--[^\n]*", "", no_block)
    return no_line


def extract_declaration(file_path: pathlib.Path, decl_name: str, rel_path: str, sha: str) -> dict | None:
    if not file_path.exists():
        return None
    lines = file_path.read_text(encoding="utf-8").splitlines()
    short_name = decl_name.split(".")[-1]

    match_idx: int | None = None
    match_kind: str = "theorem"
    matched_full: str = decl_name

    # Pass 1: exact declaration name match
    for idx, line in enumerate(lines):
        m = DECL_RE.match(line)
        if m:
            found_name = m.group(2)
            if found_name == decl_name or found_name.endswith("." + decl_name):
                match_idx = idx
                match_kind = m.group(1)
                matched_full = found_name
                break

    # Pass 2: short suffix match
    if match_idx is None:
        for idx, line in enumerate(lines):
            m = DECL_RE.match(line)
            if m:
                found_name = m.group(2)
                if found_name == short_name or found_name.endswith("." + short_name):
                    match_idx = idx
                    match_kind = m.group(1)
                    matched_full = found_name
                    break

    if match_idx is None:
        return None

    # Look backwards for contiguous attributes and docstring (/-- ... -/)
    doc_start = match_idx
    j = match_idx - 1
    while j >= 0 and (lines[j].strip() == "" or lines[j].lstrip().startswith("@[")):
        j -= 1
    docstring = ""
    if j >= 0 and lines[j].rstrip().endswith("-/"):
        k = j
        while k >= 0:
            if "/--" in lines[k]:
                docstring = "\n".join(lines[k : j + 1])
                doc_start = k
                break
            k -= 1

    # Find end of declaration body
    end_idx = match_idx + 1
    while end_idx < len(lines):
        line = lines[end_idx]
        if line and not line[0].isspace() and TOP_LEVEL_BOUNDARY_RE.match(line):
            break
        end_idx += 1
    while end_idx > match_idx + 1 and lines[end_idx - 1].strip() == "":
        end_idx -= 1

    # Active namespace context before match_idx
    ns_stack: list[str] = []
    for line in lines[:match_idx]:
        nm = re.match(r"^namespace\s+([^\s]+)", line)
        if nm:
            ns_stack.append(nm.group(1))
        elif re.match(r"^end\s+([^\s]+)", line):
            em = re.match(r"^end\s+([^\s]+)", line)
            if em and ns_stack and ns_stack[-1] == em.group(1):
                ns_stack.pop()

    raw_body_lines = lines[match_idx:end_idx]
    full_code = "\n".join(raw_body_lines)
    has_sorry = bool(re.search(r"\bsorry\b", strip_lean_comments(full_code)))

    # Keep snippet readable while preserving full proof when <= 140 lines
    max_lines = 140
    truncated = len(raw_body_lines) > max_lines
    snippet_lines = raw_body_lines[:max_lines]
    if truncated:
        snippet_lines.append(
            f"  -- ... ({len(raw_body_lines) - max_lines} more lines on GitHub) ..."
        )

    # Extract imports from top of file (useful context for LLM proof generation)
    imports = [
        line.strip()
        for line in lines[:80]
        if line.startswith("import ")
    ]

    # Extract milestone title from docstring if present
    milestone_match = re.search(r"Milestone:\s*\*([^*]+)\*", docstring)
    milestone = milestone_match.group(1).strip() if milestone_match else None

    clean_doc = re.sub(r"^/--\s*|\s*-/$", "", docstring.strip()).strip()
    start_line = match_idx + 1
    end_line = end_idx

    return {
        "key": f"{rel_path}::{decl_name}",
        "file": f"SymplecticGeometry/{rel_path}",
        "rel_path": rel_path,
        "declaration": matched_full,
        "namespace": ".".join(ns_stack),
        "kind": match_kind,
        "start_line": start_line,
        "end_line": end_line,
        "line_count": len(raw_body_lines),
        "truncated": truncated,
        "has_sorry": has_sorry,
        "milestone": milestone,
        "docstring": clean_doc,
        "code": "\n".join(snippet_lines),
        "imports": imports[:12],
        "github_url": f"{GITHUB_BLOB_BASE}/{sha}/SymplecticGeometry/{rel_path}#L{start_line}-L{end_line}",
    }


def scan_milestones(sg_root: pathlib.Path, sha: str) -> tuple[list[dict], int]:
    lean_files = sorted(sg_root.rglob("*.lean"))
    milestones: list[dict] = []
    for f in lean_files:
        text = f.read_text(encoding="utf-8")
        rel = str(f.relative_to(sg_root))
        file_has_sorry = bool(re.search(r"\bsorry\b", strip_lean_comments(text)))
        for m in re.finditer(r"Milestone:\s*\*([^*]+)\*", text):
            title = " ".join(m.group(1).split())
            line_no = text[: m.start()].count("\n") + 1
            after = text[m.end() : m.end() + 700]
            dm = re.search(
                r"^\s*(?:@\[.*?\]\s*)*(?:noncomputable\s+|protected\s+)?(theorem|lemma|def|structure)\s+([^\s({:\[]+)",
                after,
                re.M,
            )
            decl = dm.group(2) if dm else ""
            milestones.append(
                {
                    "title": title,
                    "rel_path": rel,
                    "file": f"SymplecticGeometry/{rel}",
                    "line": line_no,
                    "declaration": decl,
                    "key": f"{rel}::{decl}" if decl else rel,
                    "has_sorry": file_has_sorry,
                    "github_url": f"{GITHUB_BLOB_BASE}/{sha}/SymplecticGeometry/{rel}#L{line_no}",
                }
            )
    return milestones, len(lean_files)


def build_symbol_index(sg_root: pathlib.Path, sha: str) -> dict:
    """Index every Lean 4 file and top-level declaration across SymplecticGeometry/ for hyperlinked exploration."""
    lean_files = sorted(sg_root.rglob("*.lean"))
    files: list[str] = []
    symbols: dict[str, list[list]] = {}
    total_decls = 0

    for fi, f in enumerate(lean_files):
        rel = str(f.relative_to(sg_root))
        files.append(rel)
        text = f.read_text(encoding="utf-8")
        ns_stack: list[str] = []
        for ln, line in enumerate(text.splitlines(), 1):
            nm = re.match(r"^namespace\s+([^\s]+)", line)
            if nm:
                ns_stack.append(nm.group(1))
                continue
            em = re.match(r"^end\s+([^\s]+)", line)
            if em and ns_stack and ns_stack[-1] == em.group(1):
                ns_stack.pop()
                continue
            m = DECL_RE.match(line)
            if not m:
                continue
            kind, name = m.group(1), m.group(2)
            clean_name = name.removeprefix("_root_.")
            short = clean_name.split(".")[-1]
            k = kind[0]  # t/l/d/s/a/i/c
            if clean_name != short:
                entry = [fi, ln, k, clean_name]
            else:
                entry = [fi, ln, k]
            symbols.setdefault(short, []).append(entry)
            total_decls += 1

    return {
        "repo": "FormalCommons/symplectic-geometry",
        "commit": sha,
        "totalFiles": len(files),
        "totalDeclarations": total_decls,
        "files": files,
        "symbols": symbols,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync FormalCommons/symplectic-geometry index.")
    parser.add_argument("--repo", type=pathlib.Path, default=None, help="Path to local clone")
    parser.add_argument("--fetch", action="store_true", help="Clone or pull FormalCommons repo")
    args = parser.parse_args()

    repo = ensure_repo(args.repo, args.fetch)
    sg_root = repo / "SymplecticGeometry"
    if not sg_root.exists():
        print(f"Error: {sg_root} not found", file=sys.stderr)
        return 1

    sha = get_commit_sha(repo)
    ref_keys = collect_referenced_lean_keys()

    declarations: dict[str, dict] = {}
    missing: list[str] = []
    for key in ref_keys:
        if "::" not in key:
            missing.append(key)
            continue
        rel_path, decl_name = key.split("::", 1)
        info = extract_declaration(sg_root / rel_path, decl_name, rel_path, sha)
        if info is None:
            missing.append(key)
        else:
            declarations[key] = info

    milestones, total_files = scan_milestones(sg_root, sha)
    sorry_free = sum(1 for m in milestones if not m["has_sorry"])

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    out_path = DATA_DIR / "lean-index.json"
    prev_data = (
        json.loads(out_path.read_text(encoding="utf-8"))
        if out_path.exists()
        else None
    )

    out = {
        "repo": "FormalCommons/symplectic-geometry",
        "repo_url": "https://github.com/FormalCommons/symplectic-geometry",
        "commit": sha,
        "synced_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stats": {
            "total_lean_files": total_files,
            "total_milestones": len(milestones),
            "sorry_free_milestones": sorry_free,
            "linked_declarations": len(declarations),
            "missing_declarations": len(missing),
        },
        "declarations": declarations,
        "milestones": milestones,
    }
    out_path.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Compute diff summary against previous snapshot (for automated sync PRs & dashboard)
    prev_sha = prev_data.get("commit", "") if prev_data else ""
    prev_milestones = {m["key"]: m for m in prev_data.get("milestones", [])} if prev_data else {}
    new_milestones = [m for m in milestones if m["key"] not in prev_milestones]
    newly_proved = [
        m
        for m in milestones
        if m["key"] in prev_milestones
        and prev_milestones[m["key"]].get("has_sorry")
        and not m["has_sorry"]
    ]
    prev_decls = prev_data.get("declarations", {}) if prev_data else {}
    changed_linked = [
        k
        for k, v in declarations.items()
        if k not in prev_decls or prev_decls[k].get("code") != v.get("code")
    ]

    report_lines = [
        f"# FormalCommons Sync Report (`{sha[:10]}`)",
        "",
        f"- **Previous commit:** `{prev_sha[:10] if prev_sha else 'none'}`",
        f"- **Current commit:** `{sha[:10]}` ({total_files} Lean files, {len(milestones)} milestones, {sorry_free} sorry-free)",
        f"- **Linked SGproject declarations:** {len(declarations)}/{len(ref_keys)} resolved ({len(changed_linked)} changed)",
        f"- **New FormalCommons milestones since last sync:** {len(new_milestones)}",
        f"- **Milestones newly proved (sorry-free):** {len(newly_proved)}",
    ]
    if new_milestones:
        report_lines.append("")
        report_lines.append("## New Milestones Ready to Author")
        for m in new_milestones[:40]:
            report_lines.append(f"- **{m['title']}** — `{m['file']}:{m['line']}` (`{m['declaration']}`)")
    if changed_linked:
        report_lines.append("")
        report_lines.append("## Linked Declarations Updated")
        for k in changed_linked[:30]:
            report_lines.append(f"- `{k}`")
    if missing:
        report_lines.append("")
        report_lines.append("## Stale / Unresolved Links (Non-Fatal)")
        for k in missing:
            report_lines.append(f"- `{k}`")

    (DATA_DIR / "sync-report.md").write_text("\n".join(report_lines) + "\n", encoding="utf-8")

    # Write compact symbol index across all Lean files for the web Lean Explorer
    sym_index = build_symbol_index(sg_root, sha)
    sym_path = DATA_DIR / "lean-symbols.json"
    sym_path.write_text(json.dumps(sym_index, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    print(
        f"Synced FormalCommons/symplectic-geometry @ {sha[:10]}: "
        f"{len(declarations)}/{len(ref_keys)} linked declarations resolved, "
        f"{len(milestones)} milestones ({sorry_free} sorry-free) across {total_files} Lean files, "
        f"{sym_index['totalDeclarations']} explorer symbols indexed ({sym_path.stat().st_size // 1024} KB)."
    )
    if missing:
        print("Warning: Unresolved \\lean references:", file=sys.stderr)
        for k in missing:
            print(f"  - {k}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
