import katex from 'katex';
import rawContent from '../generated/sg-content.json';

export type InlineNode =
  | { type: 'text'; value: string }
  | { type: 'inline_math'; value: string }
  | { type: 'display_math'; value: string }
  | { type: 'code'; value: string }
  | { type: 'em'; children: InlineNode[] }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'ref'; label: string }
  | { type: 'cite'; keys: string[]; note?: string | null }
  | { type: 'link'; href: string; children: InlineNode[] };

export type ContentBlock =
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'display_math'; value: string }
  | { type: 'list'; ordered: boolean; items: InlineNode[][] }
  | { type: 'intuition'; title: string; blocks: ContentBlock[] }
  | { type: 'viz'; vizId: string; caption: InlineNode[]; captionPlain: string }
  | StatementBlock;

export interface LeanDecl {
  key: string;
  file: string;
  rel_path: string;
  declaration: string;
  namespace: string;
  kind: string;
  start_line: number;
  end_line: number;
  line_count: number;
  truncated: boolean;
  has_sorry: boolean;
  milestone: string | null;
  docstring: string;
  code: string;
  imports: string[];
  github_url: string;
}

export interface CachedProof {
  tag: string;
  label: string;
  lean_key: string;
  lean_sha: string;
  provider: string;
  model: string;
  generated_at: string;
  levels: {
    sketch: string;
    standard: string;
    lean_aligned: string;
  };
}

export interface StatementBlock {
  type: 'statement';
  tag: string;
  env: string;
  kindLabel: string;
  number: string;
  title: string;
  titleInline: InlineNode[];
  label: string;
  leanKey: string | null;
  leanStatus: 'proved' | 'sorry' | 'informal' | 'stale' | 'none';
  lean: LeanDecl | null;
  cachedProof: CachedProof | null;
  handwrittenProof: ContentBlock[] | null;
  blocks: ContentBlock[];
  uses: string[];
  usedBy: string[];
  sourceFile: string;
}

export interface SectionData {
  tag: string;
  kind: 'section';
  number: string;
  title: string;
  titleInline: InlineNode[];
  label: string;
  blocks: ContentBlock[];
}

export interface ChapterData {
  tag: string;
  number: number;
  slug: string;
  isConventions: boolean;
  title: string;
  label: string;
  sourceFile: string;
  intro: ContentBlock[];
  sections: SectionData[];
}

export interface TagEntry {
  tag: string;
  label: string;
  kind: string;
  kindLabel: string;
  number: string;
  title: string;
  titleInline?: InlineNode[];
  chapterSlug: string;
  chapterTitle: string;
  chapterNumber: number;
  sectionTitle: string | null;
  sectionLabel: string | null;
  url: string;
  tagUrl: string;
  sourceFile: string;
  leanStatus: 'proved' | 'sorry' | 'informal' | 'stale' | 'none';
  leanKey?: string | null;
  lean: LeanDecl | null;
  cachedProof?: CachedProof | null;
  handwrittenProof?: ContentBlock[] | null;
  blocks: ContentBlock[];
  excerpt: string;
  uses: string[];
  usedBy: string[];
}

export interface GraphNode {
  id: string;
  label: string;
  title: string;
  kind: string;
  kindLabel: string;
  number: string;
  chapterNumber: number;
  chapterSlug: string;
  chapterTitle: string;
  leanStatus: string;
  url: string;
}

export interface MilestoneEntry {
  title: string;
  rel_path: string;
  file: string;
  line: number;
  declaration: string;
  key: string;
  has_sorry: boolean;
  github_url: string;
  sgTag: string | null;
}

export interface SGContent {
  meta: {
    title: string;
    subtitle: string;
    repo: string;
    repoUrl: string;
    leanRepo: string;
    leanRepoUrl: string;
    leanCommit: string;
    leanSyncedAt: string | null;
    stats: {
      chapters: number;
      tags: number;
      statements: number;
      theorems: number;
      proved: number;
      sorry: number;
      informal: number;
      cachedProofs: number;
      visualizations: number;
      leanTotalFiles: number;
      leanTotalMilestones: number;
    };
  };
  macros: Record<string, string>;
  bibliography: Record<string, Record<string, string>>;
  chapters: ChapterData[];
  conventions: TagEntry[];
  tags: Record<string, TagEntry>;
  labels: Record<
    string,
    {
      tag: string;
      kindLabel: string;
      number: string;
      title: string;
      url: string;
      tagUrl: string;
      leanStatus?: string;
      excerpt?: string;
    }
  >;
  graph: {
    nodes: GraphNode[];
    edges: { from: string; to: string }[];
  };
  visualizations: {
    vizId: string;
    caption: string;
    chapterSlug: string;
    chapterTitle: string;
    sectionTitle: string;
    anchor: string;
  }[];
  milestones: MilestoneEntry[];
}

export const sgContent = rawContent as unknown as SGContent;

export function withBase(path: string): string {
  const rawBase = import.meta.env.BASE_URL || '/';
  const base = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase;
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${base}${clean}` || '/';
}

export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderMath(tex: string, displayMode = false): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      macros: { ...sgContent.macros },
    });
  } catch {
    return `<code>${escapeHtml(tex)}</code>`;
  }
}

export function renderInlineNodes(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return escapeHtml(node.value);
        case 'inline_math':
          return renderMath(node.value, false);
        case 'display_math':
          return `<div class="sg-display-math">${renderMath(node.value, true)}</div>`;
        case 'code':
          return `<code class="sg-inline-code">${escapeHtml(node.value)}</code>`;
        case 'em':
          return `<em>${renderInlineNodes(node.children)}</em>`;
        case 'strong':
          return `<strong>${renderInlineNodes(node.children)}</strong>`;
        case 'link':
          return `<a href="${escapeHtml(node.href)}" target="_blank" rel="noopener noreferrer" class="sg-ext-link">${renderInlineNodes(node.children)}</a>`;
        case 'ref': {
          const target = sgContent.labels[node.label];
          if (!target) {
            return `<span class="sg-broken-ref">[?${escapeHtml(node.label)}]</span>`;
          }
          const href = withBase(target.tagUrl);
          return `<a href="${escapeHtml(href)}" class="sg-ref" data-ref-label="${escapeHtml(node.label)}" data-ref-tag="${escapeHtml(target.tag)}">${escapeHtml(target.number)}</a>`;
        }
        case 'cite': {
          const links = node.keys
            .map((k) => {
              const bib = sgContent.bibliography[k];
              const label = bib ? bib.short : k;
              const title = bib
                ? `${bib.author} (${bib.year}). ${bib.title}`
                : k;
              return `<a href="${escapeHtml(withBase('/bibliography#' + k))}" class="sg-cite" title="${escapeHtml(title)}">${escapeHtml(label)}</a>`;
            })
            .join(', ');
          const notePart = node.note ? `, ${escapeHtml(node.note)}` : '';
          return `<span class="sg-cite-group">[${links}${notePart}]</span>`;
        }
      }
    })
    .join('');
}

export function renderBlocksHtml(blocks: ContentBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'paragraph':
          return `<p>${renderInlineNodes(block.children)}</p>`;
        case 'display_math':
          return `<div class="sg-display-math">${renderMath(block.value, true)}</div>`;
        case 'list': {
          const tag = block.ordered ? 'ol' : 'ul';
          const items = block.items
            .map((item) => `<li>${renderInlineNodes(item)}</li>`)
            .join('');
          return `<${tag} class="sg-list">${items}</${tag}>`;
        }
        case 'intuition':
          return `<aside class="sg-intuition"><div class="sg-intuition-title">${escapeHtml(block.title)}</div><div class="sg-intuition-body">${renderBlocksHtml(block.blocks)}</div></aside>`;
        default:
          return '';
      }
    })
    .join('\n');
}

/**
 * Render Markdown + LaTeX math ($...$ and $$...$$) to HTML (used for cached or streamed proofs).
 */
export function renderMarkdownMath(md: string): string {
  const displaySlots: string[] = [];
  let text = md.replace(/\$\$([\s\S]+?)\$\$/g, (_, math) => {
    const idx = displaySlots.length;
    displaySlots.push(`<div class="sg-display-math">${renderMath(math.trim(), true)}</div>`);
    return `\n\n@@DISPLAY_${idx}@@\n\n`;
  });

  const inlineSlots: string[] = [];
  text = text.replace(/\$([^$\n]+?)\$/g, (_, math) => {
    const idx = inlineSlots.length;
    inlineSlots.push(renderMath(math.trim(), false));
    return `@@INLINE_${idx}@@`;
  });

  const codeSlots: string[] = [];
  text = text.replace(/`([^`\n]+?)`/g, (_, code) => {
    const idx = codeSlots.length;
    codeSlots.push(`<code class="sg-inline-code">${escapeHtml(code)}</code>`);
    return `@@CODE_${idx}@@`;
  });

  const paras = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const html = paras
    .map((p) => {
      if (/^@@DISPLAY_\d+@@$/.test(p)) return p;
      // Numbered list block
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

export function getChapterStats(chapter: ChapterData) {
  let statements = 0;
  let proved = 0;
  let informal = 0;
  let vizCount = 0;
  const walk = (blocks: ContentBlock[]) => {
    for (const b of blocks) {
      if (b.type === 'viz') vizCount++;
      if (b.type === 'statement' && b.env !== 'convention') {
        statements++;
        if (b.leanStatus === 'proved') proved++;
        if (b.leanStatus === 'informal') informal++;
      }
    }
  };
  walk(chapter.intro);
  for (const s of chapter.sections) walk(s.blocks);
  return { statements, proved, informal, vizCount };
}
