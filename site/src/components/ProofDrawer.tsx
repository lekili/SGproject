import { useMemo, useState } from 'react';
import katex from 'katex';
import {
  Sparkles,
  Code2,
  Copy,
  Check,
  ExternalLink,
  Settings,
  RefreshCw,
  Send,
} from 'lucide-react';
import type { CachedProof, LeanDecl } from '../lib/content';

export interface DepChip {
  tag: string;
  number: string;
  kindLabel: string;
  title: string;
  leanStatus: string;
  tagUrl: string;
}

interface Props {
  tag: string;
  label: string;
  kindLabel: string;
  number: string;
  title: string;
  statementExcerpt: string;
  leanStatus: 'proved' | 'sorry' | 'informal' | 'stale' | 'none';
  lean: LeanDecl | null;
  leanCommit: string;
  cachedProof: CachedProof | null;
  handwrittenProofHtml: string | null;
  macros: Record<string, string>;
  uses: DepChip[];
  usedBy: DepChip[];
  defaultOpen?: boolean;
  workerUrl?: string;
  leanExplorerUrl?: string;
}

type ProofLevel = 'sketch' | 'standard' | 'lean_aligned' | 'handwritten';
type TabKey = 'proof' | 'lean' | 'deps';

interface LiveSettings {
  workerUrl: string;
  provider: 'gemini' | 'openai' | 'anthropic';
  apiKey: string;
  model: string;
  baseUrl: string;
}

const SETTINGS_KEY = 'sgproject_proof_settings_v1';

function loadSettings(defaultWorker: string): LiveSettings {
  const fallback: LiveSettings = {
    workerUrl: defaultWorker,
    provider: 'gemini',
    apiKey: '',
    model: '',
    baseUrl: '',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderClientMarkdownMath(md: string, macros: Record<string, string>): string {
  const renderTex = (tex: string, displayMode: boolean) => {
    try {
      return katex.renderToString(tex, {
        displayMode,
        throwOnError: false,
        strict: false,
        macros: { ...macros },
      });
    } catch {
      return `<code>${escapeHtml(tex)}</code>`;
    }
  };

  const displaySlots: string[] = [];
  let text = md.replace(/\$\$([\s\S]+?)\$\$/g, (_, math) => {
    const idx = displaySlots.length;
    displaySlots.push(`<div class="sg-display-math">${renderTex(math.trim(), true)}</div>`);
    return `\n\n@@DISPLAY_${idx}@@\n\n`;
  });

  const inlineSlots: string[] = [];
  text = text.replace(/\$([^$\n]+?)\$/g, (_, math) => {
    const idx = inlineSlots.length;
    inlineSlots.push(renderTex(math.trim(), false));
    return `@@INLINE_${idx}@@`;
  });

  const codeSlots: string[] = [];
  text = text.replace(/`([^`\n]+?)`/g, (_, code) => {
    const idx = codeSlots.length;
    codeSlots.push(`<code class="sg-inline-code">${escapeHtml(code)}</code>`);
    return `@@CODE_${idx}@@`;
  });

  const html = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (/^@@DISPLAY_\d+@@$/.test(p)) return p;
      const lines = p.split('\n');
      if (lines.every((l) => /^\d+\.\s+/.test(l.trim()))) {
        const lis = lines
          .map((l) => {
            let item = escapeHtml(l.trim().replace(/^\d+\.\s+/, ''));
            item = item.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
            item = item.replace(/\*([^*]+)\*/g, '<em>$1</em>');
            return `<li>${item}</li>`;
          })
          .join('');
        return `<ol class="sg-list">${lis}</ol>`;
      }
      let safe = escapeHtml(p);
      safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      safe = safe.replace(/\*([^*]+)\*/g, '<em>$1</em>');
      safe = safe.replace(/\n/g, '<br/>');
      return `<p>${safe}</p>`;
    })
    .join('\n');

  return html
    .replace(/@@CODE_(\d+)@@/g, (_, i) => codeSlots[Number(i)] ?? '')
    .replace(/@@INLINE_(\d+)@@/g, (_, i) => inlineSlots[Number(i)] ?? '')
    .replace(/@@DISPLAY_(\d+)@@/g, (_, i) => displaySlots[Number(i)] ?? '');
}

function highlightLean(code: string): string {
  const escaped = escapeHtml(code);
  return escaped
    .replace(/(--[^\n]*)/g, '<span class="lean-cm">$1</span>')
    .replace(
      /\b(theorem|lemma|def|structure|by|have|obtain|exact|refine|rw|simp|fun|let|set|intro|rintro|rcases|calc|show|from|where|if|then|else|match|with|classical|letI|haveI|noncomputable|protected)\b/g,
      '<span class="lean-kw">$1</span>'
    )
    .replace(
      /\b(SmoothTwoForm|SmoothForm|Diffeotopy|SmoothEmbedding|AlmostComplexStructure|SymplecticForm|StdSpace|QuadraticForm|Matrix|Basis|Opens|ContinuousMap|CotangentBundle|ℝ|ℂ|ℤ|ℕ)\b/g,
      '<span class="lean-ty">$1</span>'
    );
}

async function discoverGeminiModel(apiKey: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };
    const valid = (data.models || []).filter(
      (m) =>
        m.name &&
        (m.supportedGenerationMethods || []).includes('generateContent') &&
        /^models\/gemini/i.test(m.name) &&
        !/embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use|vision/i.test(m.name)
    );
    if (valid.length === 0) return null;
    const byVersionDesc = (a: { name?: string }, b: { name?: string }) =>
      (b.name || '').localeCompare(a.name || '', undefined, { numeric: true });
    const pick =
      valid.find((m) => m.name === 'models/gemini-flash-latest') ||
      valid.filter((m) => /flash/i.test(m.name!) && !/lite|exp/i.test(m.name!)).sort(byVersionDesc)[0] ||
      valid.filter((m) => /flash/i.test(m.name!)).sort(byVersionDesc)[0] ||
      valid.sort(byVersionDesc)[0];
    return pick?.name ? pick.name.replace(/^models\//, '') : null;
  } catch {
    return null;
  }
}

async function callGeminiDirectStream(
  apiKey: string,
  requestedModel: string,
  system: string,
  userMsg: string,
  onDelta: (delta: string) => void
): Promise<{ text: string; modelUsed: string }> {
  const send = async (modelId: string, streaming: boolean) => {
    const clean = modelId.replace(/^models\//, '');
    const method = streaming ? 'streamGenerateContent?alt=sse&' : 'generateContent?';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      clean
    )}:${method}key=${encodeURIComponent(apiKey)}`;
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: userMsg }] }],
        generationConfig: { temperature: 0.2 },
      }),
    });
  };

  let modelUsed =
    requestedModel.trim().replace(/^models\//, '') ||
    (await discoverGeminiModel(apiKey)) ||
    'gemini-flash-latest';

  let res = await send(modelUsed, true);
  if (res.status === 404) {
    const discovered = await discoverGeminiModel(apiKey);
    if (discovered && discovered !== modelUsed) {
      modelUsed = discovered;
      res = await send(modelUsed, true);
    }
  }

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message ? `: ${errJson.error.message}` : '';
    } catch {
      // ignore non-JSON body
    }
    throw new Error(`Gemini API HTTP ${res.status} (model "${modelUsed}")${detail}`);
  }

  // Stream SSE frames live into the proof drawer
  if (res.body && res.headers.get('content-type')?.includes('text/event-stream')) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let acc = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
          };
          const chunk =
            parsed?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
          if (chunk) {
            acc += chunk;
            onDelta(chunk);
          }
        } catch {
          // ignore partial JSON
        }
      }
    }
    return { text: acc, modelUsed };
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text =
    data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  if (text) onDelta(text);
  return { text, modelUsed };
}

export default function ProofDrawer({
  tag,
  kindLabel,
  number,
  title,
  statementExcerpt,
  leanStatus,
  lean,
  leanCommit,
  cachedProof,
  handwrittenProofHtml,
  macros,
  uses,
  usedBy,
  defaultOpen = false,
  workerUrl = '',
  leanExplorerUrl = '',
}: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const [tab, setTab] = useState<TabKey>('proof');
  const [level, setLevel] = useState<ProofLevel>(
    cachedProof ? 'standard' : handwrittenProofHtml ? 'handwritten' : 'standard'
  );
  const [liveOutput, setLiveOutput] = useState<string>('');
  const [liveMeta, setLiveMeta] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<LiveSettings>(() => loadSettings(workerUrl));
  const [copiedLean, setCopiedLean] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const hasProofTrigger = Boolean(lean || cachedProof || handwrittenProofHtml || uses.length || usedBy.length);

  const displayedProofHtml = useMemo(() => {
    if (liveOutput) return renderClientMarkdownMath(liveOutput, macros);
    if (level === 'handwritten' && handwrittenProofHtml) return handwrittenProofHtml;
    if (cachedProof && level !== 'handwritten') {
      return renderClientMarkdownMath(cachedProof.levels[level], macros);
    }
    if (handwrittenProofHtml) return handwrittenProofHtml;
    return null;
  }, [liveOutput, level, cachedProof, handwrittenProofHtml, macros]);

  const highlightedLean = useMemo(() => (lean ? highlightLean(lean.code) : ''), [lean]);

  function saveSettings(next: LiveSettings) {
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  async function runLiveGeneration(requestedLevel: Exclude<ProofLevel, 'handwritten'>, customPrompt = '') {
    if (!lean) return;
    setGenerating(true);
    setErrorMsg(null);
    setLiveOutput('');
    setLiveMeta('');

    const activeWorker = settings.workerUrl.trim();
    try {
      if (activeWorker) {
        // Path A: Provider-agnostic Cloudflare Worker (streaming SSE + edge KV cache)
        const endpoint = activeWorker.replace(/\/$/, '') + '/api/proof';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tag,
            title: title || `${kindLabel} ${number}`,
            statement: statementExcerpt,
            leanFile: lean.file,
            leanDeclaration: lean.declaration,
            leanCode: lean.code,
            leanDocstring: lean.docstring,
            leanSha: leanCommit,
            level: requestedLevel,
            followUp: customPrompt || undefined,
            stream: true,
          }),
        });
        if (!res.ok) {
          throw new Error(`Proof worker returned HTTP ${res.status}: ${await res.text()}`);
        }
        const cacheHit = res.headers.get('X-Cache') === 'HIT';
        const providerHdr = res.headers.get('X-LLM-Provider') || 'worker';
        if (res.headers.get('content-type')?.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let acc = '';
          let buf = '';
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const frames = buf.split('\n\n');
            buf = frames.pop() || '';
            for (const frame of frames) {
              const dataLine = frame
                .split('\n')
                .find((l) => l.startsWith('data: '));
              if (!dataLine) continue;
              try {
                const parsed = JSON.parse(dataLine.slice(6));
                if (parsed.delta) {
                  acc += parsed.delta;
                  setLiveOutput(acc);
                }
              } catch {
                // ignore malformed chunk
              }
            }
          }
          setLiveMeta(`Live via ${providerHdr}${cacheHit ? ' (edge cache hit)' : ''}`);
        } else {
          const data = await res.json();
          setLiveOutput(data.proof || '');
          setLiveMeta(`Live via ${data.provider || providerHdr}${data.cached ? ' (edge cache hit)' : ''}`);
        }
      } else if (settings.apiKey.trim()) {
        // Path B: Bring-Your-Own-Key directly from browser
        const system =
          'You are a research mathematician specializing in symplectic geometry and Lean 4. ' +
          'Translate the given verified Lean 4 proof into a crisp mathematical proof using Markdown and LaTeX ($...$, $$...$$).';
        const depthDesc =
          requestedLevel === 'sketch'
            ? 'Give a concise 1-2 paragraph proof sketch capturing the main geometric idea.'
            : requestedLevel === 'lean_aligned'
              ? 'Give a numbered step-by-step proof explicitly referencing the key Lean 4 lemmas and steps.'
              : 'Give a complete, polished graduate-textbook proof faithful to the Lean argument.';
        const userMsg =
          `Theorem (${title || `${kindLabel} ${number}`}, Tag ${tag}):\n${statementExcerpt}\n\n` +
          `Lean 4 source (${lean.file}, lines ${lean.start_line}-${lean.end_line}):\n\`\`\`lean\n${lean.code}\n\`\`\`\n\n` +
          `${depthDesc}${customPrompt ? `\n\nReader follow-up request: ${customPrompt}` : ''}`;

        if (settings.provider === 'gemini') {
          let streamed = '';
          const { text, modelUsed } = await callGeminiDirectStream(
            settings.apiKey.trim(),
            settings.model,
            system,
            userMsg,
            (delta) => {
              streamed += delta;
              setLiveOutput(streamed);
            }
          );
          if (!streamed) setLiveOutput(text);
          setLiveMeta(`Streamed live via BYOK Gemini (${modelUsed})`);
        } else if (settings.provider === 'anthropic') {
          const model = settings.model.trim() || 'claude-sonnet-4-20250514';
          const res = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': settings.apiKey.trim(),
              'anthropic-version': '2023-06-01',
              'anthropic-dangerous-direct-browser-access': 'true',
            },
            body: JSON.stringify({
              model,
              max_tokens: 1800,
              system,
              messages: [{ role: 'user', content: userMsg }],
            }),
          });
          if (!res.ok) throw new Error(`Anthropic API HTTP ${res.status}`);
          const data = await res.json();
          const out = (data.content || [])
            .filter((b: { type: string }) => b.type === 'text')
            .map((b: { text: string }) => b.text)
            .join('');
          setLiveOutput(out);
          setLiveMeta(`Generated live via BYOK Anthropic (${model})`);
        } else {
          const base = (settings.baseUrl.trim() || 'https://api.openai.com/v1').replace(/\/$/, '');
          const model = settings.model.trim() || 'gpt-4.1-mini';
          const res = await fetch(`${base}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${settings.apiKey.trim()}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.2,
              stream: true,
              messages: [
                { role: 'system', content: system },
                { role: 'user', content: userMsg },
              ],
            }),
          });
          if (!res.ok) throw new Error(`OpenAI-compatible API HTTP ${res.status}`);
          if (res.body && res.headers.get('content-type')?.includes('text/event-stream')) {
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buf = '';
            let acc = '';
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              const lines = buf.split('\n');
              buf = lines.pop() || '';
              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) continue;
                const payload = trimmed.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;
                try {
                  const parsed = JSON.parse(payload);
                  const delta = parsed?.choices?.[0]?.delta?.content || '';
                  if (delta) {
                    acc += delta;
                    setLiveOutput(acc);
                  }
                } catch {
                  // ignore partial chunk
                }
              }
            }
            setLiveMeta(`Streamed live via BYOK ${model}`);
          } else {
            const data = await res.json();
            setLiveOutput(data?.choices?.[0]?.message?.content || '');
            setLiveMeta(`Generated live via BYOK ${model}`);
          }
        }
      } else {
        setShowSettings(true);
        setErrorMsg(
          'To run live on-demand regeneration, either configure your deployed SGproject Proof Worker URL or paste a personal API key (BYOK) below. Pre-cached proofs work offline with zero setup.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate live proof.');
    } finally {
      setGenerating(false);
    }
  }

  if (!hasProofTrigger) return null;

  return (
    <div>
      {!defaultOpen && (
        <div className="sg-statement-actions">
          <button
            type="button"
            className={`sg-action-link ${lean ? 'primary' : ''}`}
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
          >
            <span>{open ? '▾' : '▸'}</span>
            {open
              ? 'Hide proof'
              : lean
                ? 'Proof (Lean 4)'
                : handwrittenProofHtml
                  ? 'Proof'
                  : `Dependencies (${uses.length + usedBy.length})`}
          </button>

          {lean && (
            <button
              type="button"
              className="sg-action-link"
              onClick={() => {
                setTab('lean');
                setOpen(true);
              }}
            >
              Lean source
            </button>
          )}

          {lean && leanExplorerUrl && (
            <a
              href={`${leanExplorerUrl}?file=${encodeURIComponent(lean.rel_path)}&line=${lean.start_line}`}
              className="sg-action-link"
            >
              Lean explorer
            </a>
          )}

          {(uses.length > 0 || usedBy.length > 0) && (
            <button
              type="button"
              className="sg-action-link"
              onClick={() => {
                setTab('deps');
                setOpen(true);
              }}
            >
              {uses.length > 0 ? `Uses ${uses.length}` : ''}
              {uses.length > 0 && usedBy.length > 0 ? ', ' : ''}
              {usedBy.length > 0 ? `Used by ${usedBy.length}` : ''}
            </button>
          )}
        </div>
      )}

      {open && (
        <div className="sg-proof-panel">
          <div className="sg-tabs">
            <div className="sg-tab-list" role="tablist">
              <button
                role="tab"
                aria-selected={tab === 'proof'}
                className={`sg-tab ${tab === 'proof' ? 'active' : ''}`}
                onClick={() => setTab('proof')}
              >
                Proof
              </button>
              {lean && (
                <button
                  role="tab"
                  aria-selected={tab === 'lean'}
                  className={`sg-tab ${tab === 'lean' ? 'active' : ''}`}
                  onClick={() => setTab('lean')}
                >
                  Lean 4
                </button>
              )}
              <button
                role="tab"
                aria-selected={tab === 'deps'}
                className={`sg-tab ${tab === 'deps' ? 'active' : ''}`}
                onClick={() => setTab('deps')}
              >
                Dependencies ({uses.length + usedBy.length})
              </button>
            </div>

            {lean && (
              <button
                type="button"
                className="sg-link-btn"
                style={{ fontSize: '0.78rem' }}
                onClick={() => setShowSettings((s) => !s)}
                title="Configure live Proof Worker URL or BYOK API key"
              >
                <Settings size={12} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                {showSettings ? 'Hide API' : 'API settings'}
              </button>
            )}
          </div>

          {showSettings && lean && (
            <div
              style={{
                padding: '0.85rem 1.1rem',
                background: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border)',
                fontSize: '0.8rem',
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: '0.5rem' }}>
                Live Lean-to-Proof Backend (Worker or BYOK — stored locally in your browser)
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '0.55rem',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                  <span>Cloudflare Worker URL (recommended)</span>
                  <input
                    type="url"
                    placeholder="https://sgproject-proofs.yourname.workers.dev"
                    value={settings.workerUrl}
                    onChange={(e) => saveSettings({ ...settings, workerUrl: e.target.value })}
                    style={{
                      padding: '0.35rem 0.5rem',
                      borderRadius: '5px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-elevated)',
                      color: 'var(--ink)',
                    }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                  <span>Or BYOK Provider</span>
                  <select
                    value={settings.provider}
                    onChange={(e) =>
                      saveSettings({
                        ...settings,
                        provider: e.target.value as LiveSettings['provider'],
                      })
                    }
                    style={{
                      padding: '0.35rem 0.5rem',
                      borderRadius: '5px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-elevated)',
                      color: 'var(--ink)',
                    }}
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="anthropic">Anthropic Claude</option>
                    <option value="openai">OpenAI / Compatible</option>
                  </select>
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                  <span>BYOK API Key (optional)</span>
                  <input
                    type="password"
                    placeholder="Paste key for direct browser call"
                    value={settings.apiKey}
                    onChange={(e) => saveSettings({ ...settings, apiKey: e.target.value })}
                    style={{
                      padding: '0.35rem 0.5rem',
                      borderRadius: '5px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-elevated)',
                      color: 'var(--ink)',
                    }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                  <span>Model override (optional — auto-detects for Gemini)</span>
                  <input
                    type="text"
                    placeholder="Auto (recommended) or e.g. gemini-flash-latest"
                    value={settings.model}
                    onChange={(e) => saveSettings({ ...settings, model: e.target.value })}
                    style={{
                      padding: '0.35rem 0.5rem',
                      borderRadius: '5px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-elevated)',
                      color: 'var(--ink)',
                    }}
                  />
                </label>
                {settings.provider === 'openai' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <span>Custom Base URL (OpenRouter / Ollama)</span>
                    <input
                      type="url"
                      placeholder="https://openrouter.ai/api/v1 or http://localhost:11434/v1"
                      value={settings.baseUrl}
                      onChange={(e) => saveSettings({ ...settings, baseUrl: e.target.value })}
                      style={{
                        padding: '0.35rem 0.5rem',
                        borderRadius: '5px',
                        border: '1px solid var(--border-strong)',
                        background: 'var(--bg-elevated)',
                        color: 'var(--ink)',
                      }}
                    />
                  </label>
                )}
              </div>
              <div style={{ marginTop: '0.5rem', color: 'var(--ink-muted)', fontSize: '0.74rem' }}>
                Get a free Gemini API key with your Google login at{' '}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  aistudio.google.com/apikey ↗
                </a>
                . Leave Model blank to auto-select the best active Gemini model on your key.
              </div>
            </div>
          )}

          {tab === 'proof' && (
            <div style={{ padding: '0.95rem 1.15rem' }}>
              {lean && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    marginBottom: '0.85rem',
                    paddingBottom: '0.7rem',
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    {(['sketch', 'standard', 'lean_aligned'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        className={`sg-btn sg-btn-sm ${level === lvl && !liveOutput ? 'sg-btn-primary' : ''}`}
                        onClick={() => {
                          setLiveOutput('');
                          setLiveMeta('');
                          setErrorMsg(null);
                          setLevel(lvl);
                        }}
                      >
                        {lvl === 'sketch'
                          ? 'Sketch'
                          : lvl === 'standard'
                            ? 'Standard Proof'
                            : 'Lean-Aligned Steps'}
                      </button>
                    ))}
                    {handwrittenProofHtml && (
                      <button
                        className={`sg-btn sg-btn-sm ${level === 'handwritten' && !liveOutput ? 'sg-btn-primary' : ''}`}
                        onClick={() => {
                          setLiveOutput('');
                          setLevel('handwritten');
                        }}
                      >
                        Author Proof
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <button
                      className="sg-btn sg-btn-sm sg-btn-teal"
                      disabled={generating}
                      onClick={() =>
                        runLiveGeneration(level === 'handwritten' ? 'standard' : level)
                      }
                    >
                      <RefreshCw size={13} className={generating ? 'spin' : ''} />
                      {generating ? 'Synthesizing from Lean…' : 'Live Generate from Lean'}
                    </button>
                    <button
                      className="sg-btn sg-btn-sm"
                      title="Copy the verified Lean 4 proof & prompt to paste into Gemini/ChatGPT/Claude web chat"
                      onClick={() => {
                        const prompt =
                          `Translate this verified Lean 4 proof from FormalCommons/symplectic-geometry into a clear graduate-level mathematical proof in LaTeX.\n\n` +
                          `Theorem (${title || `${kindLabel} ${number}`}, SGproject Tag ${tag}):\n${statementExcerpt}\n\n` +
                          `Lean 4 file: ${lean.file} (L${lean.start_line}-L${lean.end_line})\n\`\`\`lean\n${lean.code}\n\`\`\``;
                        navigator.clipboard?.writeText(prompt);
                        setCopiedPrompt(true);
                        setTimeout(() => setCopiedPrompt(false), 1800);
                      }}
                    >
                      {copiedPrompt ? <Check size={13} /> : <Copy size={13} />}
                      {copiedPrompt ? 'Copied Prompt ✓' : 'Copy Prompt'}
                    </button>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div
                  style={{
                    padding: '0.7rem 0.9rem',
                    marginBottom: '0.85rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--amber-soft)',
                    border: '1px solid var(--amber-border)',
                    color: 'var(--amber)',
                    fontSize: '0.83rem',
                  }}
                >
                  {errorMsg}
                </div>
              )}

              {displayedProofHtml ? (
                <>
                  <div
                    className="sg-proof-body"
                    style={{ padding: 0 }}
                    dangerouslySetInnerHTML={{ __html: displayedProofHtml }}
                  />
                  <div
                    style={{
                      marginTop: '0.85rem',
                      fontSize: '0.75rem',
                      color: 'var(--ink-faint)',
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                    }}
                  >
                    <span>
                      {liveMeta
                        ? liveMeta
                        : cachedProof && level !== 'handwritten'
                          ? `Pre-cached from Lean commit ${cachedProof.lean_sha.slice(0, 10)} · ${cachedProof.model}`
                          : 'Author-written LaTeX proof'}
                    </span>
                    {lean && (
                      <a href={lean.github_url} target="_blank" rel="noopener noreferrer">
                        Verify formal proof in {lean.file} ↗
                      </a>
                    )}
                  </div>
                </>
              ) : lean ? (
                <div
                  style={{
                    padding: '0.9rem 1rem',
                    background: 'var(--bg-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.88rem',
                    color: 'var(--ink-muted)',
                  }}
                >
                  <p style={{ marginTop: 0 }}>
                    This theorem is <strong>verified in Lean 4</strong> (
                    <code>{lean.declaration}</code> in <code>{lean.file}</code>), but a static
                    prose cache has not been generated for Tag <code>{tag}</code> yet.
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <button
                      className="sg-btn sg-btn-sm sg-btn-primary"
                      disabled={generating}
                      onClick={() => runLiveGeneration('standard')}
                    >
                      <Sparkles size={13} /> Generate Proof Live from Lean
                    </button>
                    <button
                      className="sg-btn sg-btn-sm"
                      onClick={() => setTab('lean')}
                    >
                      <Code2 size={13} /> Read Lean 4 Source Directly
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    padding: '0.9rem 1rem',
                    background: 'var(--violet-soft)',
                    border: '1px solid var(--violet-border)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.88rem',
                  }}
                >
                  <strong>Not yet formalized in Lean 4</strong> ({leanStatus}). SGproject tracks
                  the full mathematical literature without blocking on formalization—contributions
                  to either the LaTeX proof or{' '}
                  <a
                    href="https://github.com/FormalCommons/symplectic-geometry"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    FormalCommons/symplectic-geometry
                  </a>{' '}
                  are welcome.
                </div>
              )}

              {lean && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!followUp.trim()) return;
                    runLiveGeneration(
                      level === 'handwritten' ? 'standard' : level,
                      followUp.trim()
                    );
                  }}
                  style={{
                    marginTop: '0.95rem',
                    paddingTop: '0.8rem',
                    borderTop: '1px dashed var(--border)',
                    display: 'flex',
                    gap: '0.45rem',
                  }}
                >
                  <input
                    type="text"
                    value={followUp}
                    onChange={(e) => setFollowUp(e.target.value)}
                    placeholder="Ask to expand a step or change exposition level (e.g. 'Expand the Cartan formula step')…"
                    style={{
                      flex: 1,
                      padding: '0.45rem 0.7rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-elevated)',
                      color: 'var(--ink)',
                      fontSize: '0.83rem',
                    }}
                  />
                  <button
                    type="submit"
                    className="sg-btn sg-btn-sm sg-btn-primary"
                    disabled={generating || !followUp.trim()}
                  >
                    <Send size={13} /> Expand
                  </button>
                </form>
              )}
            </div>
          )}

          {tab === 'lean' && lean && (
            <div>
              <div
                style={{
                  padding: '0.7rem 1.1rem',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  fontSize: '0.8rem',
                  background: 'var(--bg-elevated)',
                }}
              >
                <div>
                  <span className={`sg-status-dot ${lean.has_sorry ? 'sg-status-sorry' : 'sg-status-proved'}`}>
                    {lean.has_sorry ? 'Contains sorry' : 'Verified · 0 sorry'}
                  </span>{' '}
                  <code className="sg-inline-code">
                    {lean.file}:{lean.start_line}–{lean.end_line}
                  </code>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  {leanExplorerUrl && (
                    <a
                      href={`${leanExplorerUrl}?file=${encodeURIComponent(lean.rel_path)}&line=${lean.start_line}`}
                      className="sg-btn sg-btn-sm sg-btn-teal"
                    >
                      Explore with hyperlinks →
                    </a>
                  )}
                  <button
                    className="sg-btn sg-btn-sm"
                    onClick={() => {
                      navigator.clipboard?.writeText(lean.code);
                      setCopiedLean(true);
                      setTimeout(() => setCopiedLean(false), 1800);
                    }}
                  >
                    {copiedLean ? <Check size={13} /> : <Copy size={13} />}
                    {copiedLean ? 'Copied' : 'Copy Lean'}
                  </button>
                  <a
                    href={lean.github_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sg-btn sg-btn-sm"
                  >
                    <ExternalLink size={13} /> GitHub
                  </a>
                </div>
              </div>
              {lean.docstring && (
                <div
                  style={{
                    padding: '0.65rem 1.1rem',
                    fontSize: '0.82rem',
                    color: 'var(--ink-muted)',
                    background: 'var(--bg-subtle)',
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  <strong>Lean docstring:</strong> {lean.docstring}
                </div>
              )}
              <pre className="sg-lean-code">
                <code dangerouslySetInnerHTML={{ __html: highlightedLean }} />
              </pre>
            </div>
          )}

          {tab === 'deps' && (
            <div style={{ padding: '1rem 1.15rem', display: 'grid', gap: '1rem', fontSize: '0.85rem' }}>
              <div>
                <div style={{ fontWeight: 700, marginBottom: '0.45rem', color: 'var(--ink-muted)' }}>
                  Prerequisites (Uses {uses.length})
                </div>
                {uses.length === 0 ? (
                  <div style={{ color: 'var(--ink-faint)' }}>Foundational item (no earlier tag prerequisites).</div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                    {uses.map((u) => (
                      <a key={u.tag} href={u.tagUrl} className="sg-btn sg-btn-sm">
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background:
                              u.leanStatus === 'proved'
                                ? 'var(--teal)'
                                : u.leanStatus === 'informal'
                                  ? 'var(--violet)'
                                  : 'var(--ink-faint)',
                          }}
                        />
                        <code>{u.tag}</code> {u.kindLabel} {u.number}
                        {u.title ? ` · ${u.title}` : ''}
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div style={{ fontWeight: 700, marginBottom: '0.45rem', color: 'var(--ink-muted)' }}>
                  Downstream Results (Used by {usedBy.length})
                </div>
                {usedBy.length === 0 ? (
                  <div style={{ color: 'var(--ink-faint)' }}>No downstream statements cite Tag {tag} yet.</div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                    {usedBy.map((u) => (
                      <a key={u.tag} href={u.tagUrl} className="sg-btn sg-btn-sm">
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background:
                              u.leanStatus === 'proved'
                                ? 'var(--teal)'
                                : u.leanStatus === 'informal'
                                  ? 'var(--violet)'
                                  : 'var(--ink-faint)',
                          }}
                        />
                        <code>{u.tag}</code> {u.kindLabel} {u.number}
                        {u.title ? ` · ${u.title}` : ''}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
