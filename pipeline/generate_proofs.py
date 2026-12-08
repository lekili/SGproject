#!/usr/bin/env python3
"""
Provider-agnostic CLI proof generator for SGproject.

Translates Lean 4 proofs indexed from FormalCommons/symplectic-geometry into
multi-level mathematical prose proofs (sketch, standard, lean_aligned) and caches
them in data/proofs/<TAG>.json keyed by lean_sha.

Supports:
  - LLM_PROVIDER=gemini     (Google Gemini API)
  - LLM_PROVIDER=anthropic  (Anthropic Messages API)
  - LLM_PROVIDER=openai     (OpenAI or any OpenAI-compatible endpoint via LLM_BASE_URL)
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parent.parent
CONTENT_JSON = ROOT / "site" / "src" / "generated" / "sg-content.json"
PROOFS_DIR = ROOT / "data" / "proofs"

SYSTEM_PROMPT = """You are a research mathematician specializing in symplectic geometry and Lean 4 formalization.
Given a LaTeX theorem statement and its verified Lean 4 proof from FormalCommons/symplectic-geometry,
produce a JSON object with three mathematically rigorous proof expositions faithful to the Lean proof structure:
1. "sketch": 1-2 crisp paragraphs giving the geometric idea and main steps.
2. "standard": A polished graduate-textbook proof in Markdown + LaTeX math ($...$ and $$...$$).
3. "lean_aligned": A step-by-step proof explicitly cross-referencing the key Lean lemmas/tactics used in the formalization.

Return ONLY valid JSON: {"sketch": "...", "standard": "...", "lean_aligned": "..."}."""


def call_llm(prompt: str, provider: str, api_key: str, model: str, base_url: str | None) -> str:
    if provider == "gemini":
        url = (
            base_url
            or f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        )
        payload = {
            "system_instruction": {"parts": [{"text": SYSTEM_PROMPT}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data["candidates"][0]["content"]["parts"][0]["text"]

    if provider == "anthropic":
        url = base_url or "https://api.anthropic.com/v1/messages"
        payload = {
            "model": model,
            "max_tokens": 2500,
            "temperature": 0.2,
            "system": SYSTEM_PROMPT,
            "messages": [{"role": "user", "content": prompt}],
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return "".join(b["text"] for b in data["content"] if b.get("type") == "text")

    # Default: OpenAI-compatible
    url = (base_url.rstrip("/") + "/chat/completions") if base_url else "https://api.openai.com/v1/chat/completions"
    payload = {
        "model": model,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"]


def default_model(provider: str) -> str:
    return {
        "gemini": "gemini-flash-latest",
        "anthropic": "claude-sonnet-4-20250514",
        "openai": "gpt-4.1-mini",
    }.get(provider, "gpt-4.1-mini")


def main() -> int:
    parser = argparse.ArgumentParser(description="Batch-generate cached proofs from Lean declarations.")
    parser.add_argument("--tag", help="Generate only for a specific 4-char tag")
    parser.add_argument("--force", action="store_true", help="Regenerate even if lean_sha matches cache")
    parser.add_argument("--dry-run", action="store_true", help="List tags that need generation without calling LLM")
    args = parser.parse_args()

    if not CONTENT_JSON.exists():
        print("Error: Run `python3 pipeline/build_content.py` first.", file=sys.stderr)
        return 1

    content = json.loads(CONTENT_JSON.read_text(encoding="utf-8"))
    lean_sha = content["meta"]["leanCommit"]
    tags: dict[str, Any] = content["tags"]

    candidates = []
    for tag, entry in tags.items():
        if args.tag and tag != args.tag.upper():
            continue
        if not entry.get("lean"):
            continue
        cache_path = PROOFS_DIR / f"{tag}.json"
        if cache_path.exists() and not args.force:
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
            if cached.get("lean_sha") == lean_sha:
                continue
        candidates.append((tag, entry))

    if args.dry_run:
        print(f"Found {len(candidates)} Lean-linked tag(s) needing proof generation (commit {lean_sha[:10]}):")
        for tag, entry in candidates:
            print(f"  - {tag}: {entry['title'] or entry['label']} ({entry['lean']['declaration']})")
        return 0

    provider = os.environ.get("LLM_PROVIDER", "gemini").lower()
    api_key = os.environ.get("LLM_API_KEY", "")
    model = os.environ.get("LLM_MODEL") or default_model(provider)
    base_url = os.environ.get("LLM_BASE_URL") or None

    if not api_key:
        print("Error: Set LLM_API_KEY (and optionally LLM_PROVIDER=gemini|anthropic|openai).", file=sys.stderr)
        return 1

    PROOFS_DIR.mkdir(parents=True, exist_ok=True)
    for tag, entry in candidates:
        lean = entry["lean"]
        prompt = (
            f"Tag: {tag}\n"
            f"Title: {entry['kindLabel']} {entry['number']} ({entry['title']})\n"
            f"Statement excerpt: {entry['excerpt']}\n\n"
            f"Lean 4 file: {lean['file']} (lines {lean['start_line']}-{lean['end_line']})\n"
            f"Docstring:\n{lean['docstring']}\n\n"
            f"Lean 4 declaration & proof:\n```lean\n{lean['code']}\n```"
        )
        print(f"Generating proof for Tag {tag} ({entry['title']}) via {provider}/{model}...")
        raw = call_llm(prompt, provider, api_key, model, base_url)
        # Strip accidental markdown code fences
        cleaned = raw.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.split("\n", 1)[1].rsplit("```", 1)[0].strip()
        parsed = json.loads(cleaned)
        record = {
            "tag": tag,
            "label": entry["label"],
            "lean_key": entry["leanKey"],
            "lean_sha": lean_sha,
            "provider": provider,
            "model": model,
            "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "levels": {
                "sketch": parsed["sketch"],
                "standard": parsed["standard"],
                "lean_aligned": parsed["lean_aligned"],
            },
        }
        (PROOFS_DIR / f"{tag}.json").write_text(
            json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
    print(f"Done. Generated {len(candidates)} cached proof file(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
