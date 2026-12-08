# AGENTS.md — Authoring & Engineering Contract for SGproject

This repository is collaboratively written and maintained by **human mathematicians** and **AI agents**. Every contribution—whether adding a theorem, syncing Lean formalizations, or building an interactive visualization—must follow the contract below.

---

## 1. Repository Architecture

| Path | Role |
|---|---|
| `tex/chapters/*.tex` | Authoritative LaTeX source chapters (ordered numerically: `01-...`, `02-...`). |
| `tex/macros.tex` | Shared math macros compiled by **both** LuaLaTeX (PDF) and KaTeX (Web). |
| `tex/conventions.tex` | Global sign and notation conventions (rendered as the Conventions drawer & Chapter 0). |
| `tex/sgproject.sty` | LaTeX style definitions for skeletal/full PDF builds. |
| `tags/tags.tsv` | **Append-only** immutable registry mapping 4-char tags (`0001`, …) to LaTeX `\label{...}` keys. |
| `data/lean-index.json` | Cached snapshot of Lean 4 declarations synced from `FormalCommons/symplectic-geometry`. |
| `data/proofs/<TAG>.json` | Optional pre-generated multi-level prose proofs (`sketch`, `standard`, `lean_aligned`) keyed by `lean_sha`. |
| `site/` | Astro + React + KaTeX + Pagefind static website. |
| `viz/` | Interactive WebGL/Canvas visualization metadata and PDF fallback snapshots (`viz/snapshots/`). |
| `pipeline/` | Zero-dependency Python 3 build scripts (`sync_lean.py`, `build_content.py`, `generate_proofs.py`, `generate_snapshots.py`). |
| `worker/` | Provider-agnostic Cloudflare Worker (`gemini`, `anthropic`, `openai`) for live streaming proof generation & caching. |

---

## 2. Disciplined LaTeX Subset

To keep both LuaLaTeX PDF compilation and web parsing fast, deterministic, and lossless:

1. **Every numbered environment MUST have a unique `\label{...}`:**
   Supported theorem-like environments:
   `definition`, `lemma`, `proposition`, `theorem`, `corollary`, `remark`, `example`, `conjecture`, `convention`.
   Use prefixes: `chap:`, `sec:`, `def:`, `lem:`, `prop:`, `thm:`, `cor:`, `rem:`, `ex:`, `conj:`, `conv:`.
2. **Never delete or reassign tags in `tags/tags.tsv`:**
   After adding new `\label{...}` entries, run:
   ```bash
   python3 pipeline/build_content.py --assign-tags
   ```
   If a result is removed or merged, mark its tag as deprecated rather than reusing the 4-char ID.
3. **Macros belong in `tex/macros.tex`:**
   Use standard `\newcommand{\foo}{...}` or `\DeclareMathOperator{\Foo}{Foo}` with simple KaTeX-compatible definitions. Avoid TeX primitives (`\def`, `\expandafter`, `\catcode`) inside chapters.
4. **Skeletal style:**
   - Lead every section with crisp geometric motivation and narrative.
   - Use `\begin{intuition} ... \end{intuition}` for geometric intuition boxes.
   - Proofs (`\begin{proof} ... \end{proof}`) are **optional**! For Lean-backed results, proofs are dynamically generated from Lean (and cached in `data/proofs/`). For unformalized results, you may include a concise handwritten `\begin{proof}...\end{proof}` or leave it skeletal.
5. **Explicit dependencies (`\uses{...}`):**
   Inside any theorem-like environment, you may add `\uses{label1, label2}` to record prerequisite edges in the dependency graph. Any `\ref{...}` inside the statement or proof is also added automatically.

---

## 3. Linking to `FormalCommons/symplectic-geometry` (Optional Enrichment)

`FormalCommons/symplectic-geometry` is an **enrichment source, never a hard dependency**. Unformalized results are first-class citizens.

When a Lean 4 formalization exists, place `\lean{...}` inside the theorem-like environment immediately after `\label{...}`:

```latex
\begin{theorem}[Affine Nonsqueezing]\label{thm:affine-nonsqueezing}
\lean{Analysis/InnerProductSpace/Symplectic/Nonsqueezing.lean::le_of_mem_symplecticGroup_of_image_closedBall_subset_stdCylinder}
\uses{def:standard-symplectic-space, def:symplectic-group}
If $A \in \Sp(2n)$ and $z_0 \in \R^{2n}$ satisfy $A(B^{2n}(r)) + z_0 \subseteq Z^{2n}(R)$, then $r \le R$.
\end{theorem}
```

Format: `<path-relative-to-SymplecticGeometry/>::<declaration_name>`.

- Sync Lean metadata locally or in CI:
  ```bash
  python3 pipeline/sync_lean.py --fetch
  # or against a local clone:
  python3 pipeline/sync_lean.py --repo /path/to/symplectic-geometry
  ```
- Formalization statuses computed automatically:
  - `proved` — Lean declaration found and contains no `sorry`.
  - `sorry` — Lean declaration found and contains `sorry`.
  - `informal` — No `\lean{...}` annotation yet.
  - `stale` — `\lean{...}` annotation did not match the cached Lean index (warning only; build still succeeds).

---

## 4. Sign Conventions

Follow [`tex/conventions.tex`](tex/conventions.tex), which aligns with McDuff–Salamon (*Introduction to Symplectic Topology*, 3rd ed.) and `FormalCommons/symplectic-geometry`:
- Standard form on $\R^{2n}$: $\omega_0 = \sum_{i=1}^n dx_i \wedge dy_i$, $\omega_0(z,w) = \langle J_0 z, w \rangle$.
- Compatible metric: $g_J(v, w) = \omega(v, Jw)$.
- Cotangent bundle: $\lambda_{\mathrm{can}} = \sum p_i\,dq_i$, $\omega_{\mathrm{can}} = -d\lambda_{\mathrm{can}} = \sum dq_i \wedge dp_i$.
- Hamiltonian vector field sign is explicitly documented per convention block (noting McDuff–Salamon $\iota_{X_H}\omega = dH$ vs. group-action/moment-map $\iota_{X_H}\omega = -dH$ so readers never hit silent sign bugs).

---

## 5. Interactive Visualizations (`\viz`)

To embed an interactive visualization:

```latex
\viz[caption={Symplectic ball embedding inside a symplectic cylinder.}]{gromov-nonsqueezing}
```

1. Register the component in `site/src/components/viz/VizRegistry.tsx`.
2. Generate or update its static PDF snapshot in `viz/snapshots/<id>.pdf` (or `.png`) via `python3 pipeline/generate_snapshots.py` (or Playwright capture).

---

## 6. Verification Checklist Before Opening a PR

```bash
python3 pipeline/build_content.py --check
npm run build:site
npm run build:pdf
```

All three commands must exit `0` with no broken `\ref` links or tag regressions.
