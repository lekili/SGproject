import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

type SymbolTuple = [number, number, string] | [number, number, string, string];

interface SgBacklink {
  tag: string;
  title: string;
  kindLabel: string;
  number: string;
}

interface LeanSymbolsPayload {
  repo: string;
  commit: string;
  totalFiles: number;
  totalDeclarations: number;
  files: string[];
  symbols: Record<string, SymbolTuple[]>;
  sgBacklinks?: Record<string, SgBacklink>;
}

interface ResolvedTarget {
  file: string;
  line: number;
  kind: string;
  fullName: string;
  score: number;
}

interface OutlineItem {
  line: number;
  kind: string;
  name: string;
  backlink?: SgBacklink;
}

interface Props {
  symbolsUrl: string;
  tagBaseUrl: string;
  commit: string;
  defaultFile?: string;
  defaultLine?: number;
  fallbackSnippets?: Record<string, { code: string; startLine: number }>;
}

const KIND_LABELS: Record<string, string> = {
  t: 'theorem',
  l: 'lemma',
  d: 'def',
  s: 'structure',
  a: 'abbrev',
  i: 'inductive',
  c: 'class',
};

const LEAN_KEYWORDS = new Set([
  'theorem', 'lemma', 'def', 'structure', 'abbrev', 'inductive', 'class', 'instance',
  'by', 'have', 'obtain', 'exact', 'refine', 'rw', 'rwa', 'simp', 'simpa', 'fun',
  'let', 'set', 'intro', 'intros', 'rintro', 'rcases', 'cases', 'match', 'with',
  'calc', 'show', 'from', 'where', 'if', 'then', 'else', 'do', 'return', 'for', 'in',
  'namespace', 'end', 'section', 'variable', 'open', 'import', 'private', 'protected',
  'noncomputable', 'local', 'scoped', 'attribute', 'classical', 'letI', 'haveI',
  'ext', 'ring', 'linarith', 'nlinarith', 'omega', 'positivity', 'aesop', 'tauto',
  'constructor', 'use', 'apply', 'change', 'congr', 'funext', 'rfl', 'sorry',
  'Prop', 'Type', 'Sort', 'Set', 'Fin', 'Nat', 'Int', 'Real', 'Complex', 'Bool',
  'true', 'false', 'and', 'or', 'not', 'forall', 'exists', 'calc', 'try', 'all_goals',
]);

// Module-level source cache so back/forward jumps are instantaneous
const fileSourceCache = new Map<string, string>();

const DECL_LINE_RE =
  /^(?:@\[.*?\]\s*)*(?:noncomputable\s+|protected\s+|private\s+|local\s+)*(theorem|lemma|def|structure|abbrev|inductive|class)\s+([^\s({:\[]+)/;

function commonDirDepth(a: string, b: string): number {
  const pa = a.split('/');
  const pb = b.split('/');
  let n = 0;
  while (n < pa.length - 1 && n < pb.length - 1 && pa[n] === pb[n]) n++;
  return n;
}

function parseImportedFiles(source: string): Set<string> {
  const imported = new Set<string>();
  for (const line of source.split('\n')) {
    const m = line.match(/^import\s+SymplecticGeometry\.([A-Za-z0-9_.]+)/);
    if (m) {
      imported.add(m[1].replaceAll('.', '/') + '.lean');
    } else if (line.trim() && !line.startsWith('import ') && !line.startsWith('--') && !line.startsWith('/-')) {
      // Stop scanning once past top import block
      if (imported.size > 0) break;
    }
  }
  return imported;
}

function parseOutline(source: string, relFile: string, backlinks?: Record<string, SgBacklink>): OutlineItem[] {
  const items: OutlineItem[] = [];
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = DECL_LINE_RE.exec(lines[i]);
    if (!m) continue;
    const lineNo = i + 1;
    items.push({
      line: lineNo,
      kind: m[1],
      name: m[2].replace(/^_root_\./, ''),
      backlink: backlinks?.[`${relFile}:${lineNo}`],
    });
  }
  return items;
}

export default function LeanExplorer({
  symbolsUrl,
  tagBaseUrl,
  commit,
  defaultFile = 'Geometry/Symplectic/Moser/Stability.lean',
  defaultLine = 282,
  fallbackSnippets = {},
}: Props) {
  const [index, setIndex] = useState<LeanSymbolsPayload | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);

  const [currentFile, setCurrentFile] = useState<string>(defaultFile);
  const [targetLine, setTargetLine] = useState<number>(defaultLine);
  const [source, setSource] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState<boolean>(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isFallbackSnippet, setIsFallbackSnippet] = useState<boolean>(false);
  const [fallbackOffset, setFallbackOffset] = useState<number>(1);

  const [sidebarTab, setSidebarTab] = useState<'outline' | 'files'>('outline');
  const [fileFilter, setFileFilter] = useState('');
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const [history, setHistory] = useState<{ file: string; line: number }[]>([]);
  const [histPos, setHistPos] = useState<number>(-1);

  const [disambig, setDisambig] = useState<{
    token: string;
    candidates: ResolvedTarget[];
    x: number;
    y: number;
  } | null>(null);
  const [linkMathlib, setLinkMathlib] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);

  const codeContainerRef = useRef<HTMLDivElement>(null);

  // Load symbol index lazily
  useEffect(() => {
    let cancelled = false;
    fetch(symbolsUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: LeanSymbolsPayload) => {
        if (!cancelled) setIndex(data);
      })
      .catch((err) => {
        if (!cancelled) setIndexError(`Could not load Lean symbol index (${err.message}).`);
      });
    return () => {
      cancelled = true;
    };
  }, [symbolsUrl]);

  // Read initial ?file=...&line=... from URL and handle browser Back/Forward
  useEffect(() => {
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const f = params.get('file') || defaultFile;
      const l = parseInt(params.get('line') || String(params.get('file') ? 1 : defaultLine), 10) || 1;
      setCurrentFile(f);
      setTargetLine(l);
      setHistory((prev) => (prev.length === 0 ? [{ file: f, line: l }] : prev));
      setHistPos((prev) => (prev === -1 ? 0 : prev));
    };
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [defaultFile, defaultLine]);

  // Navigate helper with history stack + URL query sync
  const navigateTo = useCallback(
    (file: string, line = 1, pushHist = true) => {
      setDisambig(null);
      setCurrentFile(file);
      setTargetLine(line);
      const url = new URL(window.location.href);
      url.searchParams.set('file', file);
      url.searchParams.set('line', String(line));
      if (pushHist) {
        window.history.pushState({ file, line }, '', url.toString());
        setHistory((prev) => {
          const next = prev.slice(0, histPos + 1);
          next.push({ file, line });
          return next;
        });
        setHistPos((p) => p + 1);
      } else {
        window.history.replaceState({ file, line }, '', url.toString());
      }
    },
    [histPos]
  );

  // Fetch current .lean file from GitHub raw (CORS-enabled) with cache & offline fallback
  useEffect(() => {
    if (!currentFile) return;
    let cancelled = false;
    setFileError(null);
    setIsFallbackSnippet(false);
    setFallbackOffset(1);

    const activeCommit = index?.commit || commit || 'main';
    const cacheKey = `${activeCommit}:${currentFile}`;
    const cached = fileSourceCache.get(cacheKey);
    if (cached !== undefined) {
      setSource(cached);
      setLoadingFile(false);
      return;
    }

    setLoadingFile(true);
    const rawUrl = `https://raw.githubusercontent.com/FormalCommons/symplectic-geometry/${encodeURIComponent(
      activeCommit
    )}/SymplecticGeometry/${currentFile}`;

    fetch(rawUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`GitHub raw returned HTTP ${r.status}`);
        return r.text();
      })
      .then((txt) => {
        if (cancelled) return;
        fileSourceCache.set(cacheKey, txt);
        setSource(txt);
        setLoadingFile(false);
      })
      .catch((err) => {
        if (cancelled) return;
        const fb = fallbackSnippets[currentFile];
        if (fb) {
          setSource(fb.code);
          setFallbackOffset(fb.startLine);
          setIsFallbackSnippet(true);
          setLoadingFile(false);
        } else {
          setFileError(`Could not fetch ${currentFile} from GitHub (${err.message}).`);
          setSource('');
          setLoadingFile(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentFile, index?.commit, commit, fallbackSnippets]);

  // Smooth scroll to target line after file loads
  useEffect(() => {
    if (!source || loadingFile) return;
    const id = requestAnimationFrame(() => {
      const el = document.getElementById(`lean-L${targetLine}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [source, loadingFile, targetLine, currentFile]);

  const importedFiles = useMemo(() => parseImportedFiles(source), [source]);

  const outline = useMemo(
    () => (isFallbackSnippet ? [] : parseOutline(source, currentFile, index?.sgBacklinks)),
    [source, currentFile, index?.sgBacklinks, isFallbackSnippet]
  );

  // Resolve a token (short or dotted) into ranked candidate definitions inside SymplecticGeometry/
  const resolveToken = useCallback(
    (token: string, clickLine: number): ResolvedTarget[] => {
      if (!index) return [];
      const clean = token.replace(/^_root_\./, '');
      const parts = clean.split('.');
      const short = parts[parts.length - 1];
      const raw = index.symbols[short];
      if (!raw || raw.length === 0) return [];

      const candidates: ResolvedTarget[] = raw.map((entry) => {
        const file = index.files[entry[0]];
        const line = entry[1];
        const kind = KIND_LABELS[entry[2]] || entry[2];
        const fullName = entry[3] || short;

        let score = 0;
        if (file === currentFile) {
          // Clicking a definition's own header shouldn't treat itself as higher priority unless unique
          score += line === clickLine ? 10 : 100;
        }
        if (importedFiles.has(file)) score += 60;
        if (parts.length > 1 && (fullName === clean || fullName.endsWith(`.${clean}`))) score += 50;
        score += commonDirDepth(currentFile, file) * 8;
        return { file, line, kind, fullName, score };
      });

      candidates.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
      return candidates;
    },
    [index, currentFile, importedFiles]
  );

  // Global search across all 27,780 symbols + 2,587 files
  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!index || q.length < 2) return { files: [] as string[], symbols: [] as ResolvedTarget[] };

    const matchingFiles = index.files
      .filter((f) => f.toLowerCase().includes(q))
      .slice(0, 8);

    const matchingSymbols: ResolvedTarget[] = [];
    for (const [short, entries] of Object.entries(index.symbols)) {
      if (matchingSymbols.length >= 18) break;
      const shortMatch = short.toLowerCase().includes(q);
      for (const e of entries) {
        const full = e[3] || short;
        if (shortMatch || full.toLowerCase().includes(q)) {
          matchingSymbols.push({
            file: index.files[e[0]],
            line: e[1],
            kind: KIND_LABELS[e[2]] || e[2],
            fullName: full,
            score: short.toLowerCase() === q ? 100 : short.toLowerCase().startsWith(q) ? 50 : 10,
          });
          if (matchingSymbols.length >= 18) break;
        }
      }
    }
    matchingSymbols.sort((a, b) => b.score - a.score || a.fullName.localeCompare(b.fullName));
    return { files: matchingFiles, symbols: matchingSymbols.slice(0, 14) };
  }, [index, globalQuery]);

  // Filtered file list grouped by top directory
  const filteredFiles = useMemo(() => {
    if (!index) return [];
    const q = fileFilter.trim().toLowerCase();
    const list = q
      ? index.files.filter((f) => f.toLowerCase().includes(q))
      : index.files.filter(
          (f) =>
            f.startsWith('Geometry/Symplectic/') ||
            f.startsWith('Geometry/Contact/') ||
            f.startsWith('LinearAlgebra/Symplectic/') ||
            f.startsWith('Analysis/InnerProductSpace/Symplectic/')
        );
    return list.slice(0, 220);
  }, [index, fileFilter]);

  const activeCommit = index?.commit || commit || 'main';
  const githubFileUrl = `https://github.com/FormalCommons/symplectic-geometry/blob/${activeCommit}/SymplecticGeometry/${currentFile}#L${targetLine}`;

  // Tokenize a single Lean line into React elements with hyperlinks
  const renderLeanLine = (line: string, lineNo: number, inBlockComment: boolean) => {
    if (inBlockComment) {
      return <span className="lean-cm">{line}</span>;
    }

    // Handle `import ...` lines cleanly
    const impMatch = line.match(/^(import\s+)([A-Za-z0-9_.]+)(.*)$/);
    if (impMatch) {
      const [, prefix, mod, rest] = impMatch;
      if (mod.startsWith('SymplecticGeometry.')) {
        const targetRel = mod.slice('SymplecticGeometry.'.length).replaceAll('.', '/') + '.lean';
        const exists = !index || index.files.includes(targetRel);
        return (
          <>
            <span className="lean-kw">{prefix}</span>
            {exists ? (
              <button
                type="button"
                className="sg-lean-sym sg-lean-import"
                title={`Jump to SymplecticGeometry/${targetRel}`}
                onClick={() => navigateTo(targetRel, 1)}
              >
                {mod}
              </button>
            ) : (
              <span>{mod}</span>
            )}
            <span className="lean-cm">{rest}</span>
          </>
        );
      }
      if (mod.startsWith('TauCeti.')) {
        const tcPath = mod.replaceAll('.', '/') + '.lean';
        return (
          <>
            <span className="lean-kw">{prefix}</span>
            <a
              href={`https://github.com/TauCetiProject/TauCeti/blob/main/${tcPath}`}
              target="_blank"
              rel="noopener noreferrer"
              className="sg-lean-sym sg-lean-ext"
              title="Open module in TauCeti on GitHub"
            >
              {mod}
            </a>
            <span className="lean-cm">{rest}</span>
          </>
        );
      }
      if (mod.startsWith('Mathlib.')) {
        const mlPath = mod.replaceAll('.', '/') + '.html';
        return (
          <>
            <span className="lean-kw">{prefix}</span>
            <a
              href={`https://leanprover-community.github.io/mathlib4_docs/${mlPath}`}
              target="_blank"
              rel="noopener noreferrer"
              className="sg-lean-sym sg-lean-ext"
              title="Open module in Mathlib4 Docs"
            >
              {mod}
            </a>
            <span className="lean-cm">{rest}</span>
          </>
        );
      }
    }

    // Split off trailing -- line comment (ignoring inside strings approximately)
    let codePart = line;
    let commentPart = '';
    const cmIdx = line.indexOf('--');
    if (cmIdx !== -1 && !line.slice(0, cmIdx).includes('"')) {
      codePart = line.slice(0, cmIdx);
      commentPart = line.slice(cmIdx);
    }

    // Tokenize codePart into identifiers (with dots), strings, and punctuation/whitespace
    const tokenRe = /("(?:\\.|[^"\\])*")|(\b[A-Za-z_][A-Za-z0-9_₀₁₂₃₄₅₆₇₈₉'ₗ]*(?:\.[A-Za-z_][A-Za-z0-9_₀₁₂₃₄₅₆₇₈₉'ₗ]*)*)/g;
    const parts: ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;

    while ((m = tokenRe.exec(codePart)) !== null) {
      if (m.index > last) {
        parts.push(codePart.slice(last, m.index));
      }
      if (m[1]) {
        // String literal
        parts.push(
          <span key={`s-${m.index}`} style={{ color: 'var(--amber)' }}>
            {m[1]}
          </span>
        );
      } else if (m[2]) {
        const tok = m[2];
        if (LEAN_KEYWORDS.has(tok)) {
          parts.push(
            <span key={`k-${m.index}`} className="lean-kw">
              {tok}
            </span>
          );
        } else {
          const candidates = resolveToken(tok, lineNo);
          // Filter out self-link when clicking the exact declaration name on its own line
          const externalCandidates = candidates.filter(
            (c) => !(c.file === currentFile && c.line === lineNo)
          );
          if (externalCandidates.length > 0) {
            const top = externalCandidates[0];
            const tip =
              externalCandidates.length === 1
                ? `${top.kind} ${top.fullName} — ${top.file}:${top.line}`
                : `${top.kind} ${top.fullName} (${top.file}:${top.line}) + ${externalCandidates.length - 1} more`;
            parts.push(
              <button
                key={`sym-${m.index}`}
                type="button"
                className="sg-lean-sym"
                title={tip}
                onClick={(e) => {
                  // If top candidate is clearly best (same file, imported, or unique), jump straight there;
                  // otherwise show a crisp disambiguation popover.
                  const isClearWinner =
                    externalCandidates.length === 1 ||
                    externalCandidates[0].score > externalCandidates[1].score + 15;
                  if (isClearWinner) {
                    navigateTo(top.file, top.line);
                  } else {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setDisambig({
                      token: tok,
                      candidates: externalCandidates.slice(0, 8),
                      x: Math.min(window.innerWidth - 360, Math.max(12, rect.left)),
                      y: Math.min(window.innerHeight - 240, rect.bottom + 6),
                    });
                  }
                }}
              >
                {tok}
              </button>
            );
          } else if (tok.startsWith('TauCeti.')) {
            parts.push(
              <a
                key={`tc-${m.index}`}
                href={`https://github.com/search?q=repo%3ATauCetiProject%2FTauCeti+${encodeURIComponent(
                  tok.split('.').pop() || tok
                )}&type=code`}
                target="_blank"
                rel="noopener noreferrer"
                className="sg-lean-sym sg-lean-ext"
                title={`Search ${tok} in TauCeti`}
              >
                {tok}
              </a>
            );
          } else if (
            linkMathlib &&
            tok.length >= 4 &&
            (/^[A-Z]/.test(tok) || tok.includes('.') || tok.includes('_')) &&
            !(candidates.length > 0 && candidates[0].file === currentFile && candidates[0].line === lineNo)
          ) {
            parts.push(
              <a
                key={`ml-${m.index}`}
                href={`https://leanprover-community.github.io/mathlib4_docs/find/?pattern=${encodeURIComponent(
                  tok
                )}#doc`}
                target="_blank"
                rel="noopener noreferrer"
                className="sg-lean-sym sg-lean-ml"
                title={`Look up "${tok}" in Mathlib4 Docs`}
              >
                {tok}
              </a>
            );
          } else {
            parts.push(
              <span
                key={`id-${m.index}`}
                className={
                  candidates.length > 0 && candidates[0].file === currentFile && candidates[0].line === lineNo
                    ? 'lean-ty'
                    : undefined
                }
              >
                {tok}
              </span>
            );
          }
        }
      }
      last = tokenRe.lastIndex;
    }
    if (last < codePart.length) parts.push(codePart.slice(last));
    if (commentPart) {
      parts.push(
        <span key="cm" className="lean-cm">
          {commentPart}
        </span>
      );
    }
    return parts;
  };

  // Precompute block-comment state per line for clean rendering
  const renderedLines = useMemo(() => {
    const rawLines = source.split('\n');
    let depth = 0;
    return rawLines.map((line, idx) => {
      const lineNo = fallbackOffset + idx;
      const startsInComment = depth > 0;
      // Track /- and -/ transitions
      const opens = (line.match(/\/-/g) || []).length;
      const closes = (line.match(/-\//g) || []).length;
      const isCommentLine = startsInComment || line.trimStart().startsWith('/-');
      depth = Math.max(0, depth + opens - closes);
      const backlink = index?.sgBacklinks?.[`${currentFile}:${lineNo}`];
      return { line, lineNo, isCommentLine, backlink };
    });
  }, [source, fallbackOffset, currentFile, index?.sgBacklinks]);

  const canBack = histPos > 0;
  const canForward = histPos >= 0 && histPos < history.length - 1;

  return (
    <div style={{ display: 'grid', gap: '0.85rem' }} onClick={() => disambig && setDisambig(null)}>
      {/* Explorer Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          padding: '0.65rem 0.85rem',
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.82rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="sg-btn sg-btn-sm"
            disabled={!canBack}
            title="Jump back"
            onClick={() => {
              if (!canBack) return;
              const prev = history[histPos - 1];
              setHistPos(histPos - 1);
              navigateTo(prev.file, prev.line, false);
            }}
          >
            ←
          </button>
          <button
            type="button"
            className="sg-btn sg-btn-sm"
            disabled={!canForward}
            title="Jump forward"
            onClick={() => {
              if (!canForward) return;
              const next = history[histPos + 1];
              setHistPos(histPos + 1);
              navigateTo(next.file, next.line, false);
            }}
          >
            →
          </button>
          <code className="sg-inline-code" style={{ fontSize: '0.78rem' }}>
            SymplecticGeometry/{currentFile}:{targetLine}
          </code>
        </div>

        {/* Global Symbol / File Search */}
        <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 390 }}>
          <input
            type="search"
            value={globalQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
            onChange={(e) => setGlobalQuery(e.target.value)}
            placeholder={
              index
                ? `Jump to any of ${index.totalDeclarations.toLocaleString()} declarations or ${index.totalFiles.toLocaleString()} files…`
                : 'Loading 27,780 Lean symbols…'
            }
            style={{
              width: '100%',
              padding: '0.35rem 0.6rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg)',
              color: 'var(--ink)',
              fontSize: '0.8rem',
            }}
          />
          {searchFocused &&
            globalQuery.trim().length >= 2 &&
            (searchResults.symbols.length > 0 || searchResults.files.length > 0) && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  left: 0,
                  right: 0,
                  zIndex: 80,
                  maxHeight: 340,
                  overflowY: 'auto',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 'var(--radius-sm)',
                  boxShadow: '0 10px 28px rgba(0,0,0,0.14)',
                  fontSize: '0.78rem',
                }}
              >
                {searchResults.symbols.map((s, i) => (
                  <button
                    key={`sr-${i}`}
                    type="button"
                    onMouseDown={() => {
                      navigateTo(s.file, s.line);
                      setGlobalQuery('');
                    }}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      padding: '0.45rem 0.65rem',
                      border: 'none',
                      borderBottom: '1px solid var(--border)',
                      background: 'transparent',
                      color: 'var(--ink)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                      <span style={{ color: 'var(--teal)', fontWeight: 400 }}>{s.kind} </span>
                      {s.fullName}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)' }}>
                      {s.file}:{s.line}
                    </div>
                  </button>
                ))}
                {searchResults.files.map((f) => (
                  <button
                    key={`sf-${f}`}
                    type="button"
                    onMouseDown={() => {
                      navigateTo(f, 1);
                      setGlobalQuery('');
                    }}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      padding: '0.4rem 0.65rem',
                      border: 'none',
                      borderBottom: '1px solid var(--border)',
                      background: 'var(--bg-subtle)',
                      color: 'var(--ink-muted)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.74rem',
                      cursor: 'pointer',
                    }}
                  >
                    file · {f}
                  </button>
                ))}
              </div>
            )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            <input
              type="checkbox"
              checked={linkMathlib}
              onChange={(e) => setLinkMathlib(e.target.checked)}
            />
            Mathlib links
          </label>
          <button
            type="button"
            className="sg-link-btn"
            style={{ fontSize: '0.78rem' }}
            onClick={() => {
              navigator.clipboard?.writeText(window.location.href);
              setCopiedLink(true);
              setTimeout(() => setCopiedLink(false), 1500);
            }}
          >
            {copiedLink ? 'Copied' : 'Permalink'}
          </button>
          <a
            href={githubFileUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ fontSize: '0.78rem' }}
          >
            GitHub ↗
          </a>
        </div>
      </div>

      {indexError && (
        <div style={{ fontSize: '0.82rem', color: 'var(--amber)' }}>{indexError}</div>
      )}

      {/* Main 2-pane Explorer */}
      <div className="sg-explorer-grid">
        {/* Left Sidebar: Outline / Files */}
        <aside className="sg-explorer-sidebar">
          <div style={{ display: 'flex', gap: '0.9rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.4rem', marginBottom: '0.6rem' }}>
            <button
              type="button"
              className={`sg-tab ${sidebarTab === 'outline' ? 'active' : ''}`}
              onClick={() => setSidebarTab('outline')}
            >
              Outline ({outline.length})
            </button>
            <button
              type="button"
              className={`sg-tab ${sidebarTab === 'files' ? 'active' : ''}`}
              onClick={() => setSidebarTab('files')}
            >
              Files ({index?.totalFiles ?? '…'})
            </button>
          </div>

          {sidebarTab === 'outline' ? (
            <div style={{ display: 'grid', gap: '0.22rem', fontSize: '0.77rem' }}>
              {outline.length === 0 ? (
                <div style={{ color: 'var(--ink-faint)' }}>
                  {loadingFile ? 'Loading outline…' : 'No top-level declarations in snippet.'}
                </div>
              ) : (
                outline.map((item) => (
                  <div
                    key={`${item.line}-${item.name}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      padding: '0.2rem 0.25rem',
                      borderRadius: '3px',
                      background: item.line === targetLine ? 'var(--amber-soft)' : 'transparent',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => navigateTo(currentFile, item.line, false)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.75rem',
                        color: 'var(--ink)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={`${item.kind} ${item.name} (L${item.line})`}
                    >
                      <span style={{ color: 'var(--ink-faint)', marginRight: '0.3rem' }}>
                        {item.kind[0]}
                      </span>
                      {item.name}
                    </button>
                    {item.backlink && (
                      <a
                        href={`${tagBaseUrl}${item.backlink.tag}`}
                        style={{ fontSize: '0.7rem', color: 'var(--teal)', marginLeft: '0.9rem' }}
                      >
                        SG Tag {item.backlink.tag} ({item.backlink.kindLabel} {item.backlink.number}) →
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '0.45rem' }}>
              <input
                type="search"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Filter 2,587 files (e.g. Moser, Blowup)…"
                style={{
                  width: '100%',
                  padding: '0.32rem 0.5rem',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg)',
                  color: 'var(--ink)',
                  fontSize: '0.76rem',
                }}
              />
              <div style={{ display: 'grid', gap: '0.15rem' }}>
                {filteredFiles.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => navigateTo(f, 1)}
                    style={{
                      background: f === currentFile ? 'var(--bg-subtle)' : 'transparent',
                      border: 'none',
                      padding: '0.2rem 0.3rem',
                      borderRadius: '3px',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.73rem',
                      color: f === currentFile ? 'var(--accent)' : 'var(--ink-muted)',
                      fontWeight: f === currentFile ? 600 : 400,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={f}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Right Code Viewer */}
        <div ref={codeContainerRef} className="sg-explorer-code-wrap">
          {isFallbackSnippet && (
            <div
              style={{
                padding: '0.5rem 0.85rem',
                background: 'var(--amber-soft)',
                borderBottom: '1px solid var(--border)',
                fontSize: '0.78rem',
                color: 'var(--amber)',
              }}
            >
              Showing offline cached excerpt (full file unavailable from raw.githubusercontent.com).
            </div>
          )}
          {loadingFile ? (
            <div style={{ padding: '1.5rem', color: 'var(--ink-muted)', fontSize: '0.86rem' }}>
              Fetching <code>SymplecticGeometry/{currentFile}</code>…
            </div>
          ) : fileError ? (
            <div style={{ padding: '1.5rem', color: 'var(--rose)', fontSize: '0.86rem' }}>
              {fileError}{' '}
              <a href={githubFileUrl} target="_blank" rel="noopener noreferrer">
                Open directly on GitHub ↗
              </a>
            </div>
          ) : (
            <div className="sg-explorer-code" role="region" aria-label="Lean 4 source code">
              {renderedLines.map(({ line, lineNo, isCommentLine, backlink }) => (
                <div
                  key={lineNo}
                  id={`lean-L${lineNo}`}
                  className={`sg-lean-line ${lineNo === targetLine ? 'highlighted' : ''}`}
                >
                  <button
                    type="button"
                    className="sg-lean-lno"
                    onClick={() => navigateTo(currentFile, lineNo, false)}
                    title={`Link to line ${lineNo}`}
                  >
                    {lineNo}
                  </button>
                  <span className="sg-lean-line-body">
                    {renderLeanLine(line, lineNo, isCommentLine)}
                    {backlink && (
                      <a
                        href={`${tagBaseUrl}${backlink.tag}`}
                        className="sg-lean-sg-badge"
                        title={`Open ${backlink.kindLabel} ${backlink.number}: ${backlink.title} in SGproject`}
                      >
                        SG [{backlink.tag}] {backlink.kindLabel} {backlink.number} →
                      </a>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Disambiguation Popover when an identifier exists in multiple files */}
      {disambig && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            left: disambig.x,
            top: disambig.y,
            zIndex: 150,
            width: 345,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-sm)',
            boxShadow: '0 10px 28px rgba(0,0,0,0.18)',
            padding: '0.55rem 0.65rem',
            fontSize: '0.78rem',
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: '0.4rem', fontFamily: 'var(--font-mono)' }}>
            Go to definition: {disambig.token}
          </div>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            {disambig.candidates.map((c, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => navigateTo(c.file, c.line)}
                style={{
                  textAlign: 'left',
                  padding: '0.35rem 0.45rem',
                  border: '1px solid var(--border)',
                  borderRadius: '3px',
                  background: 'var(--bg)',
                  color: 'var(--ink)',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.73rem',
                }}
              >
                <div>
                  <span style={{ color: 'var(--teal)' }}>{c.kind}</span> {c.fullName}
                </div>
                <div style={{ color: 'var(--ink-faint)', fontSize: '0.7rem' }}>
                  {c.file}:{c.line}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
