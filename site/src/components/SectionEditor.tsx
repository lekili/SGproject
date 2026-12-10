import { useEffect, useMemo, useState } from 'react';
import katex from 'katex';

export interface ExternalRefInfo {
  tag: string;
  title: string;
  chapterNumber: number;
  chapterTitle: string;
}

export interface ChapterOption {
  number: number;
  slug: string;
  title: string;
  sourceFile: string;
  tags: string[];
  externalRefs: ExternalRefInfo[];
}

export interface LabelOption {
  label: string;
  tag: string;
  kindLabel: string;
  number: string;
  title: string;
}

export interface MilestoneOption {
  key: string;
  title: string;
  declaration: string;
  sgTag: string | null;
}

interface StatementDraft {
  id: string;
  env: 'definition' | 'theorem' | 'proposition' | 'lemma' | 'corollary' | 'remark' | 'conjecture';
  title: string;
  label: string;
  uses: string[];
  leanKey: string;
  body: string;
  proof: string;
}

interface Props {
  repo: string;
  chapters: ChapterOption[];
  existingLabels: LabelOption[];
  milestones: MilestoneOption[];
  macros: Record<string, string>;
}

const ENV_PREFIX: Record<StatementDraft['env'], string> = {
  definition: 'def',
  theorem: 'thm',
  proposition: 'prop',
  lemma: 'lem',
  corollary: 'cor',
  remark: 'rem',
  conjecture: 'conj',
};

const ENV_TITLE: Record<StatementDraft['env'], string> = {
  definition: 'Definition',
  theorem: 'Theorem',
  proposition: 'Proposition',
  lemma: 'Lemma',
  corollary: 'Corollary',
  remark: 'Remark',
  conjecture: 'Conjecture',
};

const TOKEN_STORAGE_KEY = 'sgproject_github_pat_v1';

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderTexSnippet(
  tex: string,
  macros: Record<string, string>,
  labelLookup: Map<string, LabelOption>
): string {
  const renderMath = (math: string, displayMode: boolean) => {
    try {
      return katex.renderToString(math, {
        displayMode,
        throwOnError: false,
        strict: false,
        macros: { ...macros },
      });
    } catch {
      return `<code>${escapeHtml(math)}</code>`;
    }
  };

  const slots: string[] = [];
  const hold = (html: string) => {
    const idx = slots.length;
    slots.push(html);
    return `@@SLOT_${idx}@@`;
  };

  let s = tex;
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => hold(`<div class="sg-display-math">${renderMath(m.trim(), true)}</div>`));
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => hold(`<div class="sg-display-math">${renderMath(m.trim(), true)}</div>`));
  s = s.replace(/\$([^$\n]+?)\$/g, (_, m) => hold(renderMath(m.trim(), false)));
  s = s.replace(/\\ref\{([^}]+)\}/g, (_, lbl) => {
    const hit = labelLookup.get(lbl.trim());
    return hold(
      hit
        ? `<span class="sg-ref">${escapeHtml(hit.number)}</span>`
        : `<span style="color:var(--amber);">[${escapeHtml(lbl.trim())}]</span>`
    );
  });
  s = s.replace(/\\emph\{([^}]+)\}/g, (_, inner) => hold(`<em>${escapeHtml(inner)}</em>`));
  s = s.replace(/\\textbf\{([^}]+)\}/g, (_, inner) => hold(`<strong>${escapeHtml(inner)}</strong>`));
  s = s.replace(/\\texttt\{([^}]+)\}/g, (_, inner) => hold(`<code class="sg-inline-code">${escapeHtml(inner)}</code>`));

  const html = s
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (/^@@SLOT_\d+@@$/.test(p)) return p;
      return `<p>${escapeHtml(p).replace(/\n/g, ' ')}</p>`;
    })
    .join('\n');

  return html.replace(/@@SLOT_(\d+)@@/g, (_, i) => slots[Number(i)] ?? '');
}

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export default function SectionEditor({
  repo,
  chapters,
  existingLabels,
  milestones,
  macros,
}: Props) {
  const nextChapNum = (chapters[chapters.length - 1]?.number ?? 0) + 1;
  const [action, setAction] = useState<'add' | 'edit' | 'delete'>('add');
  const [target, setTarget] = useState<string>(chapters[0]?.slug || '__new__');
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [sectionTitle, setSectionTitle] = useState('');
  const [sectionLabel, setSectionLabel] = useState('');
  const [sectionLabelEdited, setSectionLabelEdited] = useState(false);
  const [introText, setIntroText] = useState('');
  const [intuitionText, setIntuitionText] = useState('');
  const [statements, setStatements] = useState<StatementDraft[]>([
    {
      id: 's1',
      env: 'theorem',
      title: '',
      label: '',
      uses: [],
      leanKey: '',
      body: '',
      proof: '',
    },
  ]);

  const [mode, setMode] = useState<'guided' | 'raw'>('guided');
  const [rawLatex, setRawLatex] = useState('');
  const [editLatex, setEditLatex] = useState('');
  const [loadingChapter, setLoadingChapter] = useState(false);
  const [loadChapterError, setLoadChapterError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [usesSearch, setUsesSearch] = useState<Record<string, string>>({});

  // Direct GitHub API publishing state
  const [ghToken, setGhToken] = useState('');
  const [rememberToken, setRememberToken] = useState(false);
  const [publishMode, setPublishMode] = useState<'pr' | 'direct'>('pr');
  const [commitMsg, setCommitMsg] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<{ url: string; message: string } | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Pick up ?mode=add|edit|delete & ?chapter=<slug> query params + saved token
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const m = params.get('mode');
    if (m === 'edit' || m === 'delete' || m === 'add') {
      setAction(m);
    }
    const ch = params.get('chapter');
    if (ch === 'new' && m !== 'edit' && m !== 'delete') {
      setTarget('__new__');
    } else if (ch && chapters.some((c) => c.slug === ch)) {
      setTarget(ch);
    } else if ((m === 'edit' || m === 'delete') && chapters.length > 0) {
      setTarget(chapters[chapters.length - 1].slug);
    }
    try {
      const saved = localStorage.getItem(TOKEN_STORAGE_KEY);
      if (saved) {
        setGhToken(saved);
        setRememberToken(true);
      }
    } catch {
      // ignore
    }
  }, [chapters]);

  const labelLookup = useMemo(() => {
    const m = new Map<string, LabelOption>();
    for (const l of existingLabels) m.set(l.label, l);
    return m;
  }, [existingLabels]);

  const isNewChapter = action === 'add' && target === '__new__';
  const selectedChapter =
    chapters.find((c) => c.slug === target) || chapters[chapters.length - 1] || chapters[0];

  // Ensure target is a real existing chapter when switching to edit or delete
  useEffect(() => {
    if ((action === 'edit' || action === 'delete') && target === '__new__' && chapters.length > 0) {
      setTarget(chapters[chapters.length - 1].slug);
    }
    setConfirmDelete(false);
    setPublishResult(null);
    setPublishError(null);
  }, [action, target, chapters]);

  // Load live chapter .tex source when in Edit mode
  useEffect(() => {
    if (action !== 'edit' || !selectedChapter) return;
    let cancelled = false;
    setLoadingChapter(true);
    setLoadChapterError(null);

    const rawUrl = `https://raw.githubusercontent.com/${repo}/main/${selectedChapter.sourceFile}`;
    fetch(rawUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((txt) => {
        if (!cancelled) {
          setEditLatex(txt);
          setLoadingChapter(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadChapterError(`Could not fetch ${selectedChapter.sourceFile} from GitHub (${err.message}).`);
          setLoadingChapter(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [action, selectedChapter, repo]);

  const newChapterSlug = slugify(newChapterTitle || sectionTitle || 'new-topic') || 'new-topic';
  const targetFilePath = isNewChapter
    ? `tex/chapters/${String(nextChapNum).padStart(2, '0')}-${newChapterSlug}.tex`
    : selectedChapter?.sourceFile || 'tex/chapters/01-linear-symplectic.tex';

  // Generate clean SGproject-compliant LaTeX from the guided form
  const generatedLatex = useMemo(() => {
    const lines: string[] = [];
    if (isNewChapter) {
      const chTitle = newChapterTitle.trim() || sectionTitle.trim() || 'Untitled Chapter';
      lines.push(`\\chapter{${chTitle}}\\label{chap:${newChapterSlug}}`);
      lines.push('');
    }
    if (sectionTitle.trim()) {
      const lbl = sectionLabel.trim() || `sec:${slugify(sectionTitle)}`;
      lines.push(`\\section{${sectionTitle.trim()}}\\label{${lbl}}`);
      lines.push('');
    }
    if (introText.trim()) {
      lines.push(introText.trim());
      lines.push('');
    }
    if (intuitionText.trim()) {
      lines.push('\\begin{intuition}');
      lines.push(intuitionText.trim());
      lines.push('\\end{intuition}');
      lines.push('');
    }
    for (const st of statements) {
      const optTitle = st.title.trim() ? `[${st.title.trim()}]` : '';
      const lbl =
        st.label.trim() ||
        `${ENV_PREFIX[st.env]}:${slugify(st.title || `${st.env}-${st.id}`)}`;
      lines.push(`\\begin{${st.env}}${optTitle}\\label{${lbl}}`);
      if (st.leanKey.trim()) {
        lines.push(`\\lean{${st.leanKey.trim()}}`);
      }
      if (st.uses.length > 0) {
        lines.push(`\\uses{${st.uses.join(', ')}}`);
      }
      lines.push(st.body.trim() || '% Statement goes here');
      lines.push(`\\end{${st.env}}`);
      lines.push('');
      if (st.proof.trim()) {
        lines.push('\\begin{proof}');
        lines.push(st.proof.trim());
        lines.push('\\end{proof}');
        lines.push('');
      }
    }
    return lines.join('\n').trim() + '\n';
  }, [isNewChapter, newChapterTitle, newChapterSlug, sectionTitle, sectionLabel, introText, intuitionText, statements]);

  const activeLatex = action === 'edit' ? editLatex : mode === 'raw' ? rawLatex : generatedLatex;

  // Real-time validation checks (skip duplicate-against-self in Edit mode)
  const warnings = useMemo(() => {
    if (action === 'delete') return [];
    const list: string[] = [];
    const seen = new Set<string>();
    const currentChapterTagSet = new Set(selectedChapter?.tags || []);
    const labelMatches = activeLatex.matchAll(/\\label\{([^}]+)\}/g);
    for (const m of labelMatches) {
      const l = m[1].trim();
      const existing = labelLookup.get(l);
      if (existing && !(action === 'edit' && currentChapterTagSet.has(existing.tag))) {
        list.push(`Label "${l}" already exists in SGproject — choose a unique label.`);
      }
      if (seen.has(l)) {
        list.push(`Duplicate label "${l}" inside this draft.`);
      }
      seen.add(l);
    }
    if (seen.size === 0 && activeLatex.trim().length > 0) {
      list.push('Add at least one \\label{...} so permanent 4-character tags can be assigned.');
    }
    const refMatches = activeLatex.matchAll(/\\ref\{([^}]+)\}/g);
    for (const m of refMatches) {
      const r = m[1].trim();
      if (!labelLookup.has(r) && !seen.has(r)) {
        list.push(`Reference \\ref{${r}} does not match an existing label (or a label in this draft).`);
      }
    }
    return list;
  }, [action, activeLatex, labelLookup, selectedChapter]);

  const unlinkedMilestones = useMemo(
    () => milestones.filter((m) => !m.sgTag),
    [milestones]
  );

  function addStatement(env: StatementDraft['env'] = 'theorem') {
    const idx = statements.length + 1;
    setStatements((prev) => [
      ...prev,
      {
        id: `s${Date.now()}-${idx}`,
        env,
        title: '',
        label: `${ENV_PREFIX[env]}:new-${idx}`,
        uses: [],
        leanKey: '',
        body: '',
        proof: '',
      },
    ]);
  }

  function updateStatement(id: string, patch: Partial<StatementDraft>) {
    setStatements((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function removeStatement(id: string) {
    setStatements((prev) => prev.filter((s) => s.id !== id));
  }

  async function copyLatex() {
    try {
      await navigator.clipboard.writeText(activeLatex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  function openInGitHubWeb() {
    copyLatex();
    if (isNewChapter) {
      const url = `https://github.com/${repo}/new/main?filename=${encodeURIComponent(
        targetFilePath
      )}&value=${encodeURIComponent(activeLatex)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      const url = `https://github.com/${repo}/edit/main/${targetFilePath}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  async function publishDirectlyToGitHub() {
    const token = ghToken.trim();
    if (!token) {
      setPublishError('Paste a fine-grained GitHub token with Contents (and Pull Requests) access for this repository.');
      return;
    }
    if (action !== 'delete' && warnings.length > 0) {
      setPublishError('Please resolve the validation warning(s) above before publishing.');
      return;
    }
    if (action === 'delete' && !confirmDelete) {
      setPublishError(`Please tick the confirmation box to delete ${targetFilePath}.`);
      return;
    }

    setPublishing(true);
    setPublishError(null);
    setPublishResult(null);

    try {
      if (rememberToken) {
        localStorage.setItem(TOKEN_STORAGE_KEY, token);
      } else {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    } catch {
      // ignore
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    };

    try {
      const apiBase = `https://api.github.com/repos/${repo}`;
      const topicTitle =
        action === 'delete'
          ? selectedChapter?.title || targetFilePath
          : action === 'edit'
            ? selectedChapter?.title || targetFilePath
            : (isNewChapter ? newChapterTitle : sectionTitle).trim() || 'new topic';
      const defaultMsg =
        action === 'delete'
          ? `Remove Chapter ${selectedChapter?.number ?? ''}: ${topicTitle}`
          : action === 'edit'
            ? `Update Chapter ${selectedChapter?.number ?? ''}: ${topicTitle}`
            : isNewChapter
              ? `Add chapter: ${topicTitle}`
              : `Add section "${topicTitle}" to ${selectedChapter?.title || targetFilePath}`;
      const message = commitMsg.trim() || defaultMsg;

      // 1. Resolve target branch (either main directly, or create a fresh branch from main for a PR)
      let targetBranch = 'main';
      if (publishMode === 'pr') {
        const refRes = await fetch(`${apiBase}/git/ref/heads/main`, { headers });
        if (!refRes.ok) throw new Error(`Could not read main branch (HTTP ${refRes.status}). Check token permissions.`);
        const refData = (await refRes.json()) as { object: { sha: string } };
        const prefix = action === 'delete' ? 'delete' : action === 'edit' ? 'edit' : 'add';
        const branchSlug = slugify(topicTitle) || 'chapter';
        targetBranch = `${prefix}/${branchSlug}-${Date.now().toString(36).slice(-4)}`;
        const createRefRes = await fetch(`${apiBase}/git/refs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ref: `refs/heads/${targetBranch}`,
            sha: refData.object.sha,
          }),
        });
        if (!createRefRes.ok) {
          throw new Error(`Could not create branch ${targetBranch} (HTTP ${createRefRes.status}).`);
        }
      }

      let commitUrl = '';
      let commitSha = '';

      if (action === 'delete') {
        // Fetch live sha of the chapter file and issue DELETE /contents/<path>
        const getRes = await fetch(
          `${apiBase}/contents/${targetFilePath}?ref=${encodeURIComponent(targetBranch)}`,
          { headers }
        );
        if (!getRes.ok) {
          throw new Error(`Could not find ${targetFilePath} on ${targetBranch} (HTTP ${getRes.status}).`);
        }
        const fileData = (await getRes.json()) as { sha: string };
        const delRes = await fetch(`${apiBase}/contents/${targetFilePath}`, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({
            message,
            sha: fileData.sha,
            branch: targetBranch,
          }),
        });
        if (!delRes.ok) {
          const errBody = await delRes.text();
          throw new Error(`GitHub delete failed (HTTP ${delRes.status}): ${errBody.slice(0, 220)}`);
        }
        const delData = (await delRes.json()) as { commit: { html_url: string; sha: string } };
        commitUrl = delData.commit.html_url;
        commitSha = delData.commit.sha;
      } else {
        // 2. Fetch existing file if appending or editing an existing chapter
        let existingSha: string | undefined;
        let finalContent = activeLatex;
        if (!isNewChapter) {
          const getRes = await fetch(
            `${apiBase}/contents/${targetFilePath}?ref=${encodeURIComponent(targetBranch)}`,
            { headers }
          );
          if (!getRes.ok) {
            throw new Error(`Could not fetch ${targetFilePath} (HTTP ${getRes.status}).`);
          }
          const fileData = (await getRes.json()) as { sha: string; content: string };
          existingSha = fileData.sha;
          if (action === 'edit') {
            finalContent = editLatex.endsWith('\n') ? editLatex : `${editLatex}\n`;
          } else {
            const currentTex = fromBase64Utf8(fileData.content).trimEnd();
            finalContent = `${currentTex}\n\n${activeLatex}`;
          }
        }

        // 3. Commit updated or new .tex file
        const putRes = await fetch(`${apiBase}/contents/${targetFilePath}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            message,
            content: toBase64Utf8(finalContent),
            branch: targetBranch,
            ...(existingSha ? { sha: existingSha } : {}),
          }),
        });
        if (!putRes.ok) {
          const errBody = await putRes.text();
          throw new Error(`GitHub commit failed (HTTP ${putRes.status}): ${errBody.slice(0, 220)}`);
        }
        const putData = (await putRes.json()) as { commit: { html_url: string; sha: string } };
        commitUrl = putData.commit.html_url;
        commitSha = putData.commit.sha;
      }

      // 4. Open Pull Request if PR mode
      if (publishMode === 'pr') {
        const prBody =
          action === 'delete'
            ? `Deletes \`${targetFilePath}\` via the SGproject web studio.\n\n- Permanent tags in \`tags/tags.tsv\` remain reserved per the immutable tag policy.`
            : action === 'edit'
              ? `Updates \`${targetFilePath}\` via the SGproject web studio.`
              : `Authored directly via the SGproject web studio.\n\n- Target file: \`${targetFilePath}\`\n- Permanent 4-character tags will be assigned automatically upon merging to \`main\`.`;
        const prRes = await fetch(`${apiBase}/pulls`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: message,
            head: targetBranch,
            base: 'main',
            body: prBody,
          }),
        });
        if (!prRes.ok) {
          throw new Error(
            `Committed to branch ${targetBranch}, but PR creation failed (HTTP ${prRes.status}). Open the PR manually on GitHub.`
          );
        }
        const prData = (await prRes.json()) as { html_url: string; number: number };
        setPublishResult({
          url: prData.html_url,
          message: `Opened Pull Request #${prData.number}! CI will verify the build automatically.`,
        });
      } else {
        setPublishResult({
          url: commitUrl,
          message: `Committed ${commitSha.slice(0, 7)} directly to main! GitHub Actions is now rebuilding the live website + PDFs (~2 min).`,
        });
      }
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Publishing failed.');
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '1.35rem' }}>
      {/* Top Action Tabs: Add | Edit | Delete */}
      <div style={{ display: 'flex', gap: '1.35rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.45rem' }}>
        <button
          type="button"
          className={`sg-tab ${action === 'add' ? 'active' : ''}`}
          onClick={() => setAction('add')}
        >
          Add Section / Chapter
        </button>
        <button
          type="button"
          className={`sg-tab ${action === 'edit' ? 'active' : ''}`}
          onClick={() => setAction('edit')}
        >
          Edit Chapter
        </button>
        <button
          type="button"
          className={`sg-tab ${action === 'delete' ? 'active' : ''}`}
          style={action === 'delete' ? { color: 'var(--rose)', borderBottomColor: 'var(--rose)' } : undefined}
          onClick={() => setAction('delete')}
        >
          Delete Chapter
        </button>
      </div>

      {/* Target & Mode Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.75rem 1.25rem',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0.85rem 1rem',
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.85rem',
        }}
      >
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--ink-muted)' }}>
            {action === 'add' ? 'Add to:' : action === 'edit' ? 'Edit chapter:' : 'Delete chapter:'}
          </span>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            style={{
              padding: '0.32rem 0.55rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg)',
              color: 'var(--ink)',
              fontSize: '0.85rem',
            }}
          >
            {chapters.map((c) => (
              <option key={c.slug} value={c.slug}>
                Chapter {c.number}: {c.title}
              </option>
            ))}
            {action === 'add' && (
              <option value="__new__">+ New Chapter (Chapter {nextChapNum})</option>
            )}
          </select>
          <code className="sg-inline-code">{targetFilePath}</code>
        </label>

        {action === 'add' && (
          <div style={{ display: 'flex', gap: '0.35rem' }}>
            <button
              type="button"
              className={`sg-btn sg-btn-sm ${mode === 'guided' ? 'sg-btn-primary' : ''}`}
              onClick={() => setMode('guided')}
            >
              Guided Builder
            </button>
            <button
              type="button"
              className={`sg-btn sg-btn-sm ${mode === 'raw' ? 'sg-btn-primary' : ''}`}
              onClick={() => {
                if (mode === 'guided') setRawLatex(generatedLatex);
                setMode('raw');
              }}
            >
              Raw LaTeX
            </button>
          </div>
        )}
      </div>

      {/* DELETE CHAPTER VIEW */}
      {action === 'delete' && selectedChapter && (
        <div
          style={{
            maxWidth: 740,
            padding: '1.25rem 1.35rem',
            border: '1px solid var(--border)',
            borderLeft: '3px solid var(--rose)',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg)',
            display: 'grid',
            gap: '1rem',
            fontSize: '0.88rem',
          }}
        >
          <div>
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.3rem', margin: '0 0 0.35rem' }}>
              Delete Chapter {selectedChapter.number}: {selectedChapter.title}
            </h2>
            <div style={{ color: 'var(--ink-muted)', fontSize: '0.83rem' }}>
              File to remove: <code className="sg-inline-code">{selectedChapter.sourceFile}</code>
            </div>
          </div>

          {/* Cross-reference safety check */}
          {selectedChapter.externalRefs.length === 0 ? (
            <div
              style={{
                padding: '0.75rem 0.9rem',
                background: 'var(--teal-soft)',
                border: '1px solid var(--teal-border)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--teal)',
                fontSize: '0.83rem',
              }}
            >
              <strong>Safe to delete:</strong> No other chapter references labels defined in this
              file. Its {selectedChapter.tags.length} permanent tag(s) (
              <code>{selectedChapter.tags.join(', ')}</code>) will remain safely reserved in{' '}
              <code>tags/tags.tsv</code>.
            </div>
          ) : (
            <div
              style={{
                padding: '0.75rem 0.9rem',
                background: 'var(--amber-soft)',
                border: '1px solid var(--amber-border)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--amber)',
                fontSize: '0.83rem',
              }}
            >
              <strong>Warning — {selectedChapter.externalRefs.length} external reference(s) depend on this chapter:</strong>
              <ul style={{ margin: '0.35rem 0 0 1.1rem', padding: 0 }}>
                {selectedChapter.externalRefs.slice(0, 8).map((r) => (
                  <li key={r.tag}>
                    Tag <code>{r.tag}</code> ({r.title}) in Chapter {r.chapterNumber} ({r.chapterTitle})
                  </li>
                ))}
              </ul>
              Deleting this file without updating those references will cause CI’s reference check to fail.
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 500 }}>
            <input
              type="checkbox"
              checked={confirmDelete}
              onChange={(e) => setConfirmDelete(e.target.checked)}
            />
            <span>
              Confirm deletion of <code>{selectedChapter.sourceFile}</code>
            </span>
          </label>

          {/* Direct GitHub Token Delete & Commit */}
          <div
            style={{
              padding: '0.95rem 1rem',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              display: 'grid',
              gap: '0.65rem',
              fontSize: '0.82rem',
            }}
          >
            <div style={{ fontWeight: 600 }}>Commit deletion directly from this page (GitHub Token)</div>
            <label style={{ display: 'grid', gap: '0.2rem' }}>
              <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                Fine-grained GitHub Token (scoped to <code>{repo}</code>: Contents + Pull Requests)
              </span>
              <input
                type="password"
                value={ghToken}
                onChange={(e) => setGhToken(e.target.value)}
                placeholder="github_pat_..."
                style={{
                  padding: '0.38rem 0.55rem',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg)',
                  color: 'var(--ink)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.78rem',
                }}
              />
            </label>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center', fontSize: '0.78rem' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <input
                  type="radio"
                  checked={publishMode === 'direct'}
                  onChange={() => setPublishMode('direct')}
                />
                Commit deletion directly to <code>main</code>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <input
                  type="radio"
                  checked={publishMode === 'pr'}
                  onChange={() => setPublishMode('pr')}
                />
                Open Pull Request
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <input
                  type="checkbox"
                  checked={rememberToken}
                  onChange={(e) => setRememberToken(e.target.checked)}
                />
                Remember token in browser
              </label>
            </div>

            <input
              type="text"
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              placeholder={`Remove Chapter ${selectedChapter.number}: ${selectedChapter.title}`}
              style={{
                padding: '0.38rem 0.55rem',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg)',
                color: 'var(--ink)',
                fontSize: '0.8rem',
              }}
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', alignItems: 'center' }}>
              <button
                type="button"
                className="sg-btn"
                disabled={publishing || !confirmDelete}
                onClick={publishDirectlyToGitHub}
                style={{
                  borderColor: 'var(--rose)',
                  color: 'var(--rose)',
                  background: 'var(--rose-soft)',
                }}
              >
                {publishing
                  ? 'Deleting on GitHub…'
                  : publishMode === 'direct'
                    ? 'Delete & Commit to main'
                    : 'Delete via Pull Request'}
              </button>

              <a
                href={`https://github.com/${repo}/blob/main/${selectedChapter.sourceFile}`}
                target="_blank"
                rel="noopener noreferrer"
                className="sg-btn"
              >
                Or open file on GitHub ↗
              </a>
            </div>

            {publishError && <div style={{ color: 'var(--rose)', fontSize: '0.8rem' }}>{publishError}</div>}
            {publishResult && (
              <div style={{ color: 'var(--teal)', fontSize: '0.82rem' }}>
                {publishResult.message}{' '}
                <a href={publishResult.url} target="_blank" rel="noopener noreferrer">
                  View on GitHub ↗
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Split Editor + Live Preview (Add & Edit modes) */}
      {action !== 'delete' && (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: '1.75rem',
          alignItems: 'start',
        }}
      >
        {/* Left: Authoring Controls */}
        <div style={{ display: 'grid', gap: '1.1rem' }}>
          {action === 'edit' ? (
            <div style={{ display: 'grid', gap: '0.45rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Editing <code>{targetFilePath}</code>
                </label>
                {loadingChapter && (
                  <span style={{ fontSize: '0.76rem', color: 'var(--ink-faint)' }}>
                    Fetching latest file from GitHub…
                  </span>
                )}
              </div>
              {loadChapterError && (
                <div style={{ color: 'var(--rose)', fontSize: '0.8rem' }}>{loadChapterError}</div>
              )}
              <textarea
                rows={26}
                value={editLatex}
                onChange={(e) => setEditLatex(e.target.value)}
                placeholder="Loading chapter LaTeX source…"
                style={{
                  padding: '0.75rem',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-code)',
                  color: 'var(--ink)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.8rem',
                  lineHeight: 1.55,
                }}
              />
            </div>
          ) : mode === 'guided' ? (
            <>
              {isNewChapter && (
                <div style={{ display: 'grid', gap: '0.35rem' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>New Chapter Title</label>
                  <input
                    type="text"
                    value={newChapterTitle}
                    onChange={(e) => setNewChapterTitle(e.target.value)}
                    placeholder="e.g. Floer Homology and Symplectic Capacities"
                    style={{
                      padding: '0.45rem 0.65rem',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg)',
                      color: 'var(--ink)',
                    }}
                  />
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.65rem' }}>
                <div style={{ display: 'grid', gap: '0.3rem' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Section Title</label>
                  <input
                    type="text"
                    value={sectionTitle}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSectionTitle(val);
                      if (!sectionLabelEdited) {
                        setSectionLabel(`sec:${slugify(val) || 'new-section'}`);
                      }
                    }}
                    placeholder="Section title"
                    style={{
                      padding: '0.42rem 0.6rem',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg)',
                      color: 'var(--ink)',
                    }}
                  />
                </div>
                <div style={{ display: 'grid', gap: '0.3rem' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Section Label</label>
                  <input
                    type="text"
                    value={sectionLabel}
                    onChange={(e) => {
                      setSectionLabelEdited(true);
                      setSectionLabel(e.target.value);
                    }}
                    style={{
                      padding: '0.42rem 0.6rem',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg)',
                      color: 'var(--ink)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.8rem',
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gap: '0.3rem' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                  Opening Narrative (optional)
                </label>
                <textarea
                  rows={3}
                  value={introText}
                  onChange={(e) => setIntroText(e.target.value)}
                  placeholder="Motivating paragraph introducing the topic (use $...$ and \[...\] for LaTeX math)…"
                  style={{
                    padding: '0.5rem 0.65rem',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg)',
                    color: 'var(--ink)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.82rem',
                    resize: 'vertical',
                  }}
                />
              </div>

              <div style={{ display: 'grid', gap: '0.3rem' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                  Geometric Intuition Box (optional)
                </label>
                <textarea
                  rows={2}
                  value={intuitionText}
                  onChange={(e) => setIntuitionText(e.target.value)}
                  placeholder="Optional heuristic explanation rendered in an intuition callout…"
                  style={{
                    padding: '0.5rem 0.65rem',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg)',
                    color: 'var(--ink)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.82rem',
                    resize: 'vertical',
                  }}
                />
              </div>

              {/* Statements */}
              <div style={{ display: 'grid', gap: '0.9rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                    Statements ({statements.length})
                  </span>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    {(['definition', 'theorem', 'proposition', 'lemma', 'remark'] as const).map(
                      (env) => (
                        <button
                          key={env}
                          type="button"
                          className="sg-btn sg-btn-sm"
                          onClick={() => addStatement(env)}
                        >
                          + {ENV_TITLE[env]}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {statements.map((st, idx) => {
                  const uq = (usesSearch[st.id] || '').trim().toLowerCase();
                  const suggestedUses = uq
                    ? existingLabels
                        .filter(
                          (l) =>
                            !st.uses.includes(l.label) &&
                            (l.label.toLowerCase().includes(uq) ||
                              l.title.toLowerCase().includes(uq) ||
                              l.tag.toLowerCase().includes(uq))
                        )
                        .slice(0, 6)
                    : [];

                  return (
                    <div
                      key={st.id}
                      style={{
                        padding: '0.9rem',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-subtle)',
                        display: 'grid',
                        gap: '0.6rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <strong style={{ fontSize: '0.82rem' }}>
                          Item {idx + 1}: {ENV_TITLE[st.env]}
                        </strong>
                        <button
                          type="button"
                          className="sg-link-btn"
                          style={{ fontSize: '0.76rem' }}
                          onClick={() => removeStatement(st.id)}
                        >
                          Remove
                        </button>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr 1fr', gap: '0.45rem' }}>
                        <select
                          value={st.env}
                          onChange={(e) => {
                            const nextEnv = e.target.value as StatementDraft['env'];
                            const baseSlug = st.label.includes(':')
                              ? st.label.split(':')[1]
                              : slugify(st.title || `item-${idx + 1}`);
                            updateStatement(st.id, {
                              env: nextEnv,
                              label: `${ENV_PREFIX[nextEnv]}:${baseSlug}`,
                            });
                          }}
                          style={{
                            padding: '0.35rem 0.45rem',
                            border: '1px solid var(--border-strong)',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg)',
                            color: 'var(--ink)',
                            fontSize: '0.8rem',
                          }}
                        >
                          {(Object.keys(ENV_TITLE) as StatementDraft['env'][]).map((k) => (
                            <option key={k} value={k}>
                              {ENV_TITLE[k]}
                            </option>
                          ))}
                        </select>

                        <input
                          type="text"
                          value={st.title}
                          placeholder="Title (optional)"
                          onChange={(e) => {
                            const val = e.target.value;
                            updateStatement(st.id, {
                              title: val,
                              label: `${ENV_PREFIX[st.env]}:${slugify(val) || `item-${idx + 1}`}`,
                            });
                          }}
                          style={{
                            padding: '0.35rem 0.5rem',
                            border: '1px solid var(--border-strong)',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg)',
                            color: 'var(--ink)',
                            fontSize: '0.8rem',
                          }}
                        />

                        <input
                          type="text"
                          value={st.label}
                          placeholder="thm:my-label"
                          onChange={(e) => updateStatement(st.id, { label: e.target.value })}
                          style={{
                            padding: '0.35rem 0.5rem',
                            border: '1px solid var(--border-strong)',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg)',
                            color: 'var(--ink)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.78rem',
                          }}
                        />
                      </div>

                      <textarea
                        rows={4}
                        value={st.body}
                        onChange={(e) => updateStatement(st.id, { body: e.target.value })}
                        placeholder="Statement in LaTeX (use $...$, \[...\], \ref{thm:darboux}, \R, \Sp, \Ham, \dd)…"
                        style={{
                          padding: '0.45rem 0.6rem',
                          border: '1px solid var(--border-strong)',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg)',
                          color: 'var(--ink)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.8rem',
                          resize: 'vertical',
                        }}
                      />

                      {/* Optional Lean 4 link picker */}
                      <div style={{ display: 'grid', gap: '0.25rem' }}>
                        <label style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                          Optional Lean 4 link (leave blank for informal/unformalized results)
                        </label>
                        <input
                          type="text"
                          list={`lean-milestones-${st.id}`}
                          value={st.leanKey}
                          onChange={(e) => updateStatement(st.id, { leanKey: e.target.value })}
                          placeholder="Optional: search FormalCommons milestone or paste File.lean::decl"
                          style={{
                            padding: '0.34rem 0.5rem',
                            border: '1px solid var(--border-strong)',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg)',
                            color: 'var(--ink)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.76rem',
                          }}
                        />
                        <datalist id={`lean-milestones-${st.id}`}>
                          {unlinkedMilestones.map((m) => (
                            <option key={m.key} value={m.key}>
                              {m.title}
                            </option>
                          ))}
                        </datalist>
                      </div>

                      {/* Optional \uses prerequisites */}
                      <div style={{ display: 'grid', gap: '0.25rem' }}>
                        <label style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                          Prerequisites (<code>\uses</code>):
                        </label>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
                          {st.uses.map((u) => (
                            <span key={u} className="sg-tag-pill">
                              {u}{' '}
                              <button
                                type="button"
                                className="sg-link-btn"
                                style={{ fontSize: '0.72rem' }}
                                onClick={() =>
                                  updateStatement(st.id, {
                                    uses: st.uses.filter((x) => x !== u),
                                  })
                                }
                              >
                                ×
                              </button>
                            </span>
                          ))}
                          <input
                            type="text"
                            value={usesSearch[st.id] || ''}
                            onChange={(e) =>
                              setUsesSearch((prev) => ({ ...prev, [st.id]: e.target.value }))
                            }
                            placeholder="Search tag/label to add…"
                            style={{
                              padding: '0.24rem 0.45rem',
                              border: '1px solid var(--border)',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--bg)',
                              color: 'var(--ink)',
                              fontSize: '0.76rem',
                              width: 170,
                            }}
                          />
                        </div>
                        {suggestedUses.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.2rem' }}>
                            {suggestedUses.map((opt) => (
                              <button
                                key={opt.label}
                                type="button"
                                className="sg-btn sg-btn-sm"
                                style={{ fontSize: '0.72rem' }}
                                onClick={() => {
                                  updateStatement(st.id, { uses: [...st.uses, opt.label] });
                                  setUsesSearch((prev) => ({ ...prev, [st.id]: '' }));
                                }}
                              >
                                + [{opt.tag}] {opt.title || opt.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <details style={{ fontSize: '0.78rem' }}>
                        <summary style={{ cursor: 'pointer', color: 'var(--ink-muted)' }}>
                          Add optional handwritten proof (not needed if Lean-linked)
                        </summary>
                        <textarea
                          rows={3}
                          value={st.proof}
                          onChange={(e) => updateStatement(st.id, { proof: e.target.value })}
                          placeholder="Optional LaTeX proof body…"
                          style={{
                            marginTop: '0.35rem',
                            width: '100%',
                            padding: '0.45rem 0.6rem',
                            border: '1px solid var(--border-strong)',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg)',
                            color: 'var(--ink)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.78rem',
                          }}
                        />
                      </details>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div style={{ display: 'grid', gap: '0.4rem' }}>
              <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Raw LaTeX Source (SGproject subset)
              </label>
              <textarea
                rows={22}
                value={rawLatex}
                onChange={(e) => setRawLatex(e.target.value)}
                style={{
                  padding: '0.75rem',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-code)',
                  color: 'var(--ink)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.8rem',
                  lineHeight: 1.55,
                }}
              />
            </div>
          )}
        </div>

        {/* Right: Live Book Preview + Generated LaTeX + Publish */}
        <div style={{ display: 'grid', gap: '1.1rem', position: 'sticky', top: '4rem' }}>
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: '1.15rem 1.25rem',
              background: 'var(--bg)',
            }}
          >
            <div
              style={{
                fontSize: '0.74rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--ink-faint)',
                marginBottom: '0.75rem',
                borderBottom: '1px solid var(--border)',
                paddingBottom: '0.4rem',
              }}
            >
              Live KaTeX Preview
            </div>

            <div className="sg-article" style={{ fontSize: '1.04rem' }}>
              {isNewChapter && (newChapterTitle || sectionTitle) && (
                <h1 style={{ fontSize: '1.55rem', margin: '0 0 0.75rem' }}>
                  Chapter {nextChapNum}: {newChapterTitle || sectionTitle}
                </h1>
              )}

              {action === 'add' && mode === 'guided' ? (
                <>
                  {sectionTitle && (
                    <h2 className="sg-section-title" style={{ marginTop: 0, fontSize: '1.3rem' }}>
                      <span>{sectionTitle}</span>
                      <span className="sg-tag-link">[auto-tag]</span>
                    </h2>
                  )}
                  {introText && (
                    <div
                      dangerouslySetInnerHTML={{
                        __html: renderTexSnippet(introText, macros, labelLookup),
                      }}
                    />
                  )}
                  {intuitionText && (
                    <aside className="sg-intuition">
                      <div className="sg-intuition-title">Geometric Intuition</div>
                      <div
                        className="sg-intuition-body"
                        dangerouslySetInnerHTML={{
                          __html: renderTexSnippet(intuitionText, macros, labelLookup),
                        }}
                      />
                    </aside>
                  )}
                  {statements.map((st, i) => (
                    <article
                      key={st.id}
                      className="sg-statement"
                      data-env={st.env}
                      data-lean={st.leanKey ? 'proved' : 'informal'}
                    >
                      <header className="sg-statement-head">
                        <div className="sg-statement-heading">
                          {ENV_TITLE[st.env]} {isNewChapter ? nextChapNum : selectedChapter?.number}.
                          {i + 1}
                          {st.title && <span className="sg-statement-title"> ({st.title})</span>}.
                        </div>
                        <div className="sg-statement-meta">
                          <span
                            className={`sg-status-dot ${
                              st.leanKey ? 'sg-status-proved' : 'sg-status-informal'
                            }`}
                          >
                            {st.leanKey ? 'Lean 4' : 'Informal'}
                          </span>
                          <span className="sg-tag-link">[new]</span>
                        </div>
                      </header>
                      <div
                        className="sg-statement-body"
                        dangerouslySetInnerHTML={{
                          __html: renderTexSnippet(st.body, macros, labelLookup),
                        }}
                      />
                    </article>
                  ))}
                </>
              ) : (
                <div
                  dangerouslySetInnerHTML={{
                    __html: renderTexSnippet(activeLatex, macros, labelLookup),
                  }}
                />
              )}
            </div>
          </div>

          {warnings.length > 0 && (
            <div
              style={{
                padding: '0.7rem 0.9rem',
                border: '1px solid var(--amber-border)',
                background: 'var(--amber-soft)',
                color: 'var(--amber)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.81rem',
              }}
            >
              <strong>Check before submitting:</strong>
              <ul style={{ margin: '0.3rem 0 0 1.1rem', padding: 0 }}>
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Generated LaTeX */}
          <details open={mode === 'guided'}>
            <summary style={{ cursor: 'pointer', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              Generated LaTeX (<code>{targetFilePath}</code>)
            </summary>
            <pre className="sg-lean-code" style={{ marginTop: '0.45rem', maxHeight: 240 }}>
              {activeLatex}
            </pre>
          </details>

          {/* Submit Actions */}
          <div
            style={{
              padding: '0.95rem 1.05rem',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-subtle)',
              display: 'grid',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="sg-btn sg-btn-primary"
                onClick={openInGitHubWeb}
              >
                {action === 'edit'
                  ? 'Copy & Open Chapter Editor on GitHub ↗'
                  : isNewChapter
                    ? 'Create Chapter on GitHub ↗'
                    : 'Copy LaTeX & Open Chapter on GitHub ↗'}
              </button>
              <button type="button" className="sg-btn" onClick={copyLatex}>
                {copied ? 'Copied LaTeX ✓' : 'Copy LaTeX'}
              </button>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              {action === 'edit'
                ? 'Commit directly below with a GitHub token, or copy your edits and paste into GitHub’s web editor.'
                : isNewChapter
                  ? 'Opens GitHub’s web editor pre-filled with your new chapter file. Permanent tags and PDF inclusion happen automatically on merge to main.'
                  : 'Copies your section to clipboard and opens the chapter on GitHub—paste at the bottom and commit. Permanent 4-character tags are assigned automatically by CI.'}
            </div>

            {/* Option 2: Direct Publish via GitHub PAT right from the website */}
            <details open={action === 'edit'} style={{ borderTop: '1px solid var(--border)', paddingTop: '0.65rem', fontSize: '0.82rem' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                Publish directly from this page (GitHub Token — zero copy-paste)
              </summary>
              <div style={{ display: 'grid', gap: '0.55rem', marginTop: '0.65rem' }}>
                <label style={{ display: 'grid', gap: '0.2rem' }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                    Fine-grained GitHub Token (scoped to <code>{repo}</code>: Contents + Pull Requests)
                  </span>
                  <input
                    type="password"
                    value={ghToken}
                    onChange={(e) => setGhToken(e.target.value)}
                    placeholder="github_pat_..."
                    style={{
                      padding: '0.38rem 0.55rem',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg)',
                      color: 'var(--ink)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.78rem',
                    }}
                  />
                </label>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center', fontSize: '0.78rem' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <input
                      type="radio"
                      checked={publishMode === 'pr'}
                      onChange={() => setPublishMode('pr')}
                    />
                    Open Pull Request (recommended)
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <input
                      type="radio"
                      checked={publishMode === 'direct'}
                      onChange={() => setPublishMode('direct')}
                    />
                    Commit directly to <code>main</code> (maintainers)
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <input
                      type="checkbox"
                      checked={rememberToken}
                      onChange={(e) => setRememberToken(e.target.checked)}
                    />
                    Remember in browser
                  </label>
                </div>

                <input
                  type="text"
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder="Optional commit / PR title"
                  style={{
                    padding: '0.38rem 0.55rem',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg)',
                    color: 'var(--ink)',
                    fontSize: '0.8rem',
                  }}
                />

                <button
                  type="button"
                  className="sg-btn sg-btn-teal"
                  disabled={publishing}
                  onClick={publishDirectlyToGitHub}
                  style={{ justifySelf: 'start' }}
                >
                  {publishing
                    ? 'Publishing to GitHub…'
                    : publishMode === 'pr'
                      ? 'Publish & Open Pull Request'
                      : 'Commit Directly to main'}
                </button>

                {publishError && (
                  <div style={{ color: 'var(--rose)', fontSize: '0.8rem' }}>{publishError}</div>
                )}
                {publishResult && (
                  <div style={{ color: 'var(--teal)', fontSize: '0.82rem' }}>
                    {publishResult.message}{' '}
                    <a href={publishResult.url} target="_blank" rel="noopener noreferrer">
                      View on GitHub ↗
                    </a>
                  </div>
                )}
              </div>
            </details>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
