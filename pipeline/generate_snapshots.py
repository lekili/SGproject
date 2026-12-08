#!/usr/bin/env python3
"""
Generate publication-grade vector PDF snapshots for SGproject's interactive
visualizations so LuaLaTeX embeds crisp vector diagrams in both Skeletal and
Full PDF editions without requiring a headless browser during basic builds.
"""

from __future__ import annotations

import os
import pathlib
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SNAP_DIR = ROOT / "viz" / "snapshots"

TIKZ_FIGURES: dict[str, str] = {
    "gromov-nonsqueezing": r"""
\begin{tikzpicture}[scale=1.05, >=stealth]
  % Symplectic cylinder Z^4(R)
  \fill[teal!7] (-1.9,-1.7) rectangle (1.9,1.7);
  \draw[teal!70!black, thick] (-1.9,-1.7) -- (-1.9,1.7) (1.9,-1.7) -- (1.9,1.7);
  \draw[teal!70!black, thick, dashed] (0,1.7) ellipse (1.9 and 0.42);
  \draw[teal!70!black, thick] (0,-1.7) ellipse (1.9 and 0.42);
  \node[teal!70!black, font=\sffamily\small] at (0, 2.32) {$Z^{2n}(R) = D^2(R) \times \mathbb{R}^{2n-2}$};

  % Ball B^4(r) inside
  \shade[ball color=blue!35!cyan!30, opacity=0.72] (0,0) circle (1.55);
  \draw[blue!60!black, thick] (0,0) circle (1.55);
  \draw[blue!60!black, dashed] (0,0) ellipse (1.55 and 0.38);
  \draw[->, blue!70!black, thick] (0,0) -- (1.55,0) node[midway, above, font=\small] {$r$};
  \draw[<->, teal!75!black, thick] (-1.9,-2.28) -- (1.9,-2.28) node[midway, below, font=\small] {$2R \ge 2r$};
  \node[blue!65!black, font=\sffamily\small] at (0,-0.88) {$B^{2n}(r)$};

  % Right side: volume-preserving needle vs symplectic obstruction
  \begin{scope}[xshift=5.6cm]
    \fill[amber!8!orange!10] (-1.0,-1.7) rectangle (1.0,1.7);
    \draw[orange!70!black, thick] (-1.0,-1.7) -- (-1.0,1.7) (1.0,-1.7) -- (1.0,1.7);
    \draw[orange!70!black, thick, dashed] (0,1.7) ellipse (1.0 and 0.28);
    \draw[orange!70!black, thick] (0,-1.7) ellipse (1.0 and 0.28);
    \shade[ball color=orange!45!red!35, opacity=0.75] (0,0) ellipse (0.78 and 2.05);
    \draw[red!65!black, thick] (0,0) ellipse (0.78 and 2.05);
    \node[orange!70!black, font=\sffamily\small, align=center] at (0, 2.38) {$\mathrm{SL}(2n,\mathbb{R})$ needle\\{\footnotesize volume preserved, $R < r$}};
    \node[red!70!black, font=\sffamily\footnotesize] at (0, -2.42) {Forbidden in $\operatorname{Sp}(2n)$!};
  \end{scope}
\end{tikzpicture}
""",
    "hamiltonian-flow": r"""
\begin{tikzpicture}[scale=1.0, >=stealth]
  \draw[->, gray!70] (-3.6,0) -- (3.7,0) node[right, font=\small] {$q$};
  \draw[->, gray!70] (0,-2.1) -- (0,2.2) node[above, font=\small] {$p$};

  % Pendulum phase portrait contours: H(q,p) = p^2/2 - cos(q)
  \foreach \r in {0.55, 1.05, 1.55} {
    \draw[gray!45, smooth] (0,0) ellipse ({\r*1.25} and {\r*0.78});
  }
  % Separatrix
  \draw[teal!75!black, thick, domain=-3.14:3.14, samples=90] plot (\x, {1.55*cos(\x r / 2)});
  \draw[teal!75!black, thick, domain=-3.14:3.14, samples=90] plot (\x, {-1.55*cos(\x r / 2)});
  % Open orbits
  \draw[gray!45, domain=-3.3:3.3, samples=70] plot (\x, {1.88 + 0.24*cos(\x r)});
  \draw[gray!45, domain=-3.3:3.3, samples=70] plot (\x, {-1.88 - 0.24*cos(\x r)});

  % Initial phase blob at t=0
  \fill[blue!35, opacity=0.65] (0.95, 0.55) circle (0.34);
  \draw[blue!75!black, thick] (0.95, 0.55) circle (0.34);
  \node[blue!75!black, font=\sffamily\footnotesize] at (1.55, 0.95) {$U_0$};

  % Sheared phase blob at t=T with equal area
  \fill[orange!55, opacity=0.65]
    plot[smooth cycle, tension=0.8] coordinates {(-1.85, -0.45) (-1.15, -0.92) (-0.35, -0.95) (-0.88, -0.68) (-1.52, -0.25)};
  \draw[orange!80!black, thick]
    plot[smooth cycle, tension=0.8] coordinates {(-1.85, -0.45) (-1.15, -0.92) (-0.35, -0.95) (-0.88, -0.68) (-1.52, -0.25)};
  \node[orange!80!black, font=\sffamily\footnotesize] at (-1.55, -1.25) {$\phi_H^t(U_0)$};

  \node[font=\sffamily\footnotesize, draw=teal!60!black, fill=teal!5, rounded corners=2pt, inner sep=4pt]
    at (2.55, -1.55) {$\operatorname{Area}(\phi_H^t(U_0)) = \operatorname{Area}(U_0)$};
\end{tikzpicture}
""",
    "contact-structure": r"""
\begin{tikzpicture}[scale=1.05, >=stealth]
  \draw[->, gray!70] (-3.2,0) -- (3.3,0) node[right, font=\small] {$y$};
  \draw[->, gray!70] (0,-1.8) -- (0,2.0) node[above, font=\small] {$z$};
  \node[font=\sffamily\small, teal!75!black] at (0, 2.3) {Twisting contact planes $\xi_0 = \ker(\mathrm{d}z - y\,\mathrm{d}x)$};

  % Draw tilted contact planes along y
  \foreach \yy/\ang in {-2.4/-67, -1.6/-58, -0.8/-39, 0/0, 0.8/39, 1.6/58, 2.4/67} {
    \begin{scope}[shift={(\yy,0)}]
      \fill[blue!15!teal!18, opacity=0.82]
        ({-0.32*cos(\ang)},{-0.32*sin(\ang)-0.52}) --
        ({0.32*cos(\ang)},{0.32*sin(\ang)-0.52}) --
        ({0.32*cos(\ang)},{0.32*sin(\ang)+0.52}) --
        ({-0.32*cos(\ang)},{-0.32*sin(\ang)+0.52}) -- cycle;
      \draw[teal!70!black, semithick]
        ({-0.32*cos(\ang)},{-0.32*sin(\ang)-0.52}) --
        ({0.32*cos(\ang)},{0.32*sin(\ang)-0.52}) --
        ({0.32*cos(\ang)},{0.32*sin(\ang)+0.52}) --
        ({-0.32*cos(\ang)},{-0.32*sin(\ang)+0.52}) -- cycle;
      \draw[->, orange!80!black, thick] (0,0) -- (0,0.45);
    \end{scope}
  }
  % Legendrian front projection (cusp curve)
  \draw[red!75!black, very thick, smooth]
    plot[domain=-2.2:2.2, samples=60] (\x, {0.35*sin(1.4*\x r) + 0.15*\x});
  \node[red!75!black, font=\sffamily\footnotesize] at (2.15, 1.35) {Legendrian $\gamma' \in \xi_0$};
  \node[orange!80!black, font=\sffamily\footnotesize] at (-2.15, 1.35) {Reeb field $R = \partial_z$};
\end{tikzpicture}
""",
    "moment-polytope": r"""
\begin{tikzpicture}[scale=1.05, >=stealth]
  % Left: CP^2 simplex
  \draw[->, gray!60] (-0.3,0) -- (3.2,0) node[right, font=\small] {$\mu_1$};
  \draw[->, gray!60] (0,-0.3) -- (0,3.2) node[above, font=\small] {$\mu_2$};
  \fill[blue!15!teal!18] (0,0) -- (2.6,0) -- (0,2.6) -- cycle;
  \draw[teal!75!black, very thick] (0,0) -- (2.6,0) -- (0,2.6) -- cycle;
  \foreach \p in {(0,0), (2.6,0), (0,2.6)} {
    \fill[blue!75!black] \p circle (2.2pt);
  }
  \node[font=\sffamily\small] at (1.15, -0.72) {$\mathbb{CP}^2$ (3 fixed points)};
  \node[font=\footnotesize, teal!75!black] at (0.85, 0.85) {$T^2$ fiber};
  \node[font=\footnotesize, blue!75!black] at (1.5, 1.55) {$S^1$ edge};

  % Arrow for symplectic blowup
  \draw[->, very thick, orange!80!black] (3.5, 1.3) -- (4.85, 1.3)
    node[midway, above, font=\sffamily\footnotesize] {Blowup $\lambda$};

  % Right: Blowup CP^2 # \overline{CP^2}
  \begin{scope}[xshift=5.5cm]
    \draw[->, gray!60] (-0.3,0) -- (3.2,0) node[right, font=\small] {$\mu_1$};
    \draw[->, gray!60] (0,-0.3) -- (0,3.2) node[above, font=\small] {$\mu_2$};
    \fill[blue!15!teal!18] (0.75,0) -- (2.6,0) -- (0,2.6) -- (0,0.75) -- cycle;
    \draw[teal!75!black, very thick] (0.75,0) -- (2.6,0) -- (0,2.6) -- (0,0.75);
    \draw[orange!85!black, very thick] (0.75,0) -- (0,0.75);
    \draw[gray!55, dashed] (0,0.75) -- (0,0) -- (0.75,0);
    \foreach \p in {(0.75,0), (2.6,0), (0,2.6), (0,0.75)} {
      \fill[blue!75!black] \p circle (2.2pt);
    }
    \node[orange!85!black, font=\sffamily\footnotesize] at (0.78, 0.72) {$E \cong \mathbb{CP}^1$};
    \node[font=\sffamily\small] at (1.35, -0.72) {$\mathbb{CP}^2 \# \overline{\mathbb{CP}^2}$ (area $\pi\lambda^2$)};
  \end{scope}
\end{tikzpicture}
""",
}

STANDALONE_WRAPPER = r"""\documentclass[border=6pt]{standalone}
\usepackage{amsmath,amssymb}
\usepackage{tikz}
\definecolor{amber}{HTML}{D97706}
\begin{document}
%BODY%
\end{document}
"""


def main() -> int:
    SNAP_DIR.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    tex_cache = pathlib.Path(tempfile.gettempdir()) / "sgproject-texmf-var"
    tex_cache.mkdir(parents=True, exist_ok=True)
    env.setdefault("TEXMFVAR", str(tex_cache))
    env.setdefault("XDG_CACHE_HOME", str(tex_cache))

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = pathlib.Path(tmp)
        for viz_id, tikz_body in TIKZ_FIGURES.items():
            tex_file = tmp_path / f"{viz_id}.tex"
            tex_file.write_text(STANDALONE_WRAPPER.replace("%BODY%", tikz_body), encoding="utf-8")
            res = subprocess.run(
                ["pdflatex", "-interaction=nonstopmode", "-halt-on-error", tex_file.name],
                cwd=tmp_path,
                env=env,
                capture_output=True,
                text=True,
            )
            if res.returncode != 0:
                print(f"Error compiling snapshot {viz_id}:\n{res.stdout[-1200:]}\n{res.stderr}")
                return 1
            out_pdf = SNAP_DIR / f"{viz_id}.pdf"
            out_pdf.write_bytes((tmp_path / f"{viz_id}.pdf").read_bytes())
            print(f"Generated PDF snapshot: {out_pdf.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
