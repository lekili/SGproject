#!/usr/bin/env python3
"""
Compile both the Narrated Skeletal Edition and Full Edition PDFs of SGproject
into dist-pdf/ (and copy into site/public/pdf/ for direct web downloads).
"""

from __future__ import annotations

import os
import pathlib
import shutil
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "tex"
DIST_PDF = ROOT / "dist-pdf"
PUBLIC_PDF = ROOT / "site" / "public" / "pdf"

TARGETS = [
    ("main-skeletal", "SGproject-skeletal.pdf"),
    ("main-full", "SGproject-full.pdf"),
]


def compile_target(job: str, out_name: str, env: dict[str, str]) -> int:
    # Run pdflatex -> bibtex -> pdflatex -> pdflatex for clean TOC, tags, and citations
    cmds = [
        ["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f"{job}.tex"],
        ["bibtex", job],
        ["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f"{job}.tex"],
        ["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f"{job}.tex"],
    ]
    for cmd in cmds:
        res = subprocess.run(cmd, cwd=TEX_DIR, env=env, capture_output=True, text=True)
        if res.returncode != 0:
            # bibtex returns non-zero only on real errors; print tail
            print(f"Error running {' '.join(cmd)}:\n{res.stdout[-1800:]}\n{res.stderr}")
            return res.returncode

    built_pdf = TEX_DIR / f"{job}.pdf"
    DIST_PDF.mkdir(parents=True, exist_ok=True)
    PUBLIC_PDF.mkdir(parents=True, exist_ok=True)
    shutil.copy2(built_pdf, DIST_PDF / out_name)
    shutil.copy2(built_pdf, PUBLIC_PDF / out_name)
    print(f"Compiled {out_name} ({built_pdf.stat().st_size // 1024} KB)")
    return 0


def main() -> int:
    env = os.environ.copy()
    tex_cache = pathlib.Path(tempfile.gettempdir()) / "sgproject-texmf-var"
    tex_cache.mkdir(parents=True, exist_ok=True)
    env.setdefault("TEXMFVAR", str(tex_cache))
    env.setdefault("XDG_CACHE_HOME", str(tex_cache))

    for job, out_name in TARGETS:
        code = compile_target(job, out_name, env)
        if code != 0:
            return code
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
