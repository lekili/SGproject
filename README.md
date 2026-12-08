# SGproject — The Symplectic Geometry Project

A modern, Stacks-Project-inspired living reference and narrated skeletal textbook for **Symplectic Geometry**.

## Highlights

- **Immutable Tag System:** Every chapter, section, definition, lemma, proposition, theorem, and remark receives a permanent 4-character tag (`/tag/0001`, `/tag/000A`, …) tracked in [`tags/tags.tsv`](tags/tags.tsv).
- **Dual Output (Web + PDF):** Clean LaTeX chapters in [`tex/chapters/`](tex/chapters/) compile to both a fast static website (Astro + build-time KaTeX + Pagefind + Giscus comments) and publication-grade PDFs (**Skeletal Edition** and **Full Edition**) via LuaLaTeX.
- **Narrated Skeletal Textbook + On-Demand Lean 4 Proofs:** Pages present crisp narrative, intuition, definitions, and statements by default. Clicking **Proof / Formalization** opens a tabbed drawer with:
  1. **Mathematical Proof** — instant pre-cached proofs (*Sketch*, *Standard*, *Lean-Aligned*) plus live on-demand regeneration & step expansion via a provider-agnostic Cloudflare Worker (or Bring-Your-Own-Key).
  2. **Lean 4 Source** — syntax-highlighted declaration synced from [`FormalCommons/symplectic-geometry`](https://github.com/FormalCommons/symplectic-geometry) with direct GitHub permalinks and `sorry`-free verification status.
  3. **Dependency Graph** — prerequisites (*Uses*) and downstream results (*Used by*), color-coded by Lean formalization status.
- **Lean-Aligned, Never Lean-Blocked:** New chapters and unformalized results (such as nonlinear Gromov nonsqueezing, Floer homology, or Delzant classification) work seamlessly without requiring Lean formalizations to exist yet.
- **Modern Interactive Visualizations:** Interactive 3D WebGL (Three.js) and 2D Canvas symplectic widgets embedded via `\viz{...}` on the web, paired with automatic static figures in the PDFs.
- **Per-Tag Discussion:** Native LaTeX-capable comments on every tag page via GitHub Discussions (Giscus).

## Quick Start

```bash
# 1. Install web dependencies
npm install

# 2. (Optional) Sync Lean 4 index from FormalCommons/symplectic-geometry
python3 pipeline/sync_lean.py --fetch

# 3. Parse LaTeX chapters, validate tags, build content JSON & PDF helper files
npm run build:content

# 4. Run local dev server
npm run dev

# 5. Build full production site (Astro + Pagefind search)
npm run build:site

# 6. Build Skeletal & Full PDFs (requires LuaLaTeX / latexmk)
npm run build:pdf
```

## Contributing (Humans & AI Agents)

See [`AGENTS.md`](AGENTS.md) for the authoring contract, LaTeX subset, sign conventions, tag rules, Lean linking format, and visualization guidelines.
