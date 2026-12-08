/**
 * SGproject Provider-Agnostic Proof Generation Worker (Cloudflare Workers)
 *
 * Dynamically translates verified Lean 4 proofs from FormalCommons/symplectic-geometry
 * into human-readable Markdown + LaTeX mathematical proofs, with:
 *   - Provider-agnostic LLM backend (gemini | anthropic | openai / OpenAI-compatible)
 *   - Live GitHub fallback fetch of .lean source if leanCode is omitted
 *   - Edge KV caching keyed by (tag, leanSha, level, followUpHash)
 *   - Server-Sent Events (SSE) token streaming
 */

export interface Env {
  LLM_PROVIDER?: 'gemini' | 'anthropic' | 'openai';
  LLM_API_KEY: string;
  LLM_MODEL?: string;
  LLM_BASE_URL?: string;
  ALLOWED_ORIGINS?: string;
  PROOF_CACHE?: KVNamespace;
}

interface ProofRequest {
  tag: string;
  title?: string;
  statement?: string;
  leanFile?: string;
  leanDeclaration?: string;
  leanCode?: string;
  leanDocstring?: string;
  leanSha?: string;
  level?: 'sketch' | 'standard' | 'lean_aligned';
  followUp?: string;
  stream?: boolean;
}

const SYSTEM_PROMPT = `You are a research mathematician specializing in symplectic geometry and Lean 4 formalization.
Translate the given verified Lean 4 theorem and proof from FormalCommons/symplectic-geometry into clear, rigorous mathematical prose.
- Use clean Markdown with LaTeX math ($...$ for inline math, $$...$$ for display equations).
- Stay strictly faithful to the mathematical argument actually proved in the Lean 4 file; never invent false steps.
- Be crisp, scholarly, and directly illuminating.`;

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') || '*';
  const allowed = (env.ALLOWED_ORIGINS || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin =
    allowed.includes('*') || allowed.includes(origin) ? origin : allowed[0] || '*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'X-Cache, X-LLM-Provider',
  };
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function fetchLeanFromGitHub(leanFile: string, leanSha: string): Promise<string> {
  const cleanFile = leanFile.replace(/^\/+/, '');
  const url = `https://raw.githubusercontent.com/FormalCommons/symplectic-geometry/${encodeURIComponent(
    leanSha || 'main'
  )}/${cleanFile}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'SGproject-Proof-Worker' } });
  if (!res.ok) return '';
  const text = await res.text();
  return text.slice(0, 14000);
}

function buildUserPrompt(body: ProofRequest, leanCode: string): string {
  const level = body.level || 'standard';
  const depthInstruction =
    level === 'sketch'
      ? 'Write a concise 1–2 paragraph proof sketch capturing the core geometric and algebraic strategy.'
      : level === 'lean_aligned'
        ? 'Write a numbered step-by-step mathematical proof explicitly citing the key Lean 4 lemmas and definitions invoked in the formalization.'
        : 'Write a complete, polished graduate-textbook proof faithfully reflecting the Lean 4 argument.';

  return [
    `Tag: ${body.tag}`,
    body.title ? `Result: ${body.title}` : '',
    body.statement ? `Statement:\n${body.statement}` : '',
    body.leanFile ? `Lean 4 file: ${body.leanFile} (commit ${body.leanSha || 'main'})` : '',
    body.leanDeclaration ? `Declaration: ${body.leanDeclaration}` : '',
    body.leanDocstring ? `Docstring:\n${body.leanDocstring}` : '',
    `Lean 4 source:\n\`\`\`lean\n${leanCode}\n\`\`\``,
    depthInstruction,
    body.followUp ? `Specific reader request: ${body.followUp}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function defaultModel(provider: string): string {
  if (provider === 'gemini') return 'gemini-flash-latest';
  if (provider === 'anthropic') return 'claude-sonnet-4-20250514';
  return 'gpt-4.1-mini';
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
    const pick =
      valid.find((m) => m.name === 'models/gemini-flash-latest') ||
      valid
        .filter((m) => /flash/i.test(m.name!) && !/lite|exp/i.test(m.name!))
        .sort((a, b) => (b.name || '').localeCompare(a.name || '', undefined, { numeric: true }))[0] ||
      valid[0];
    return pick?.name ? pick.name.replace(/^models\//, '') : null;
  } catch {
    return null;
  }
}

async function callProviderNonStreaming(
  provider: string,
  env: Env,
  userPrompt: string
): Promise<string> {
  const model = env.LLM_MODEL || defaultModel(provider);

  if (provider === 'gemini') {
    const postGemini = async (m: string) => {
      const clean = m.replace(/^models\//, '');
      const base =
        env.LLM_BASE_URL ||
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          clean
        )}:generateContent`;
      const url = `${base}${base.includes('?') ? '&' : '?'}key=${encodeURIComponent(env.LLM_API_KEY)}`;
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.2 },
        }),
      });
    };

    let activeModel = model;
    let res = await postGemini(activeModel);
    if (res.status === 404 && !env.LLM_BASE_URL) {
      const discovered = await discoverGeminiModel(env.LLM_API_KEY);
      if (discovered && discovered !== activeModel) {
        activeModel = discovered;
        res = await postGemini(activeModel);
      }
    }
    if (!res.ok) throw new Error(`Gemini error ${res.status} (${activeModel}): ${await res.text()}`);
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  }

  if (provider === 'anthropic') {
    const url = env.LLM_BASE_URL || 'https://api.anthropic.com/v1/messages';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': env.LLM_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        temperature: 0.2,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic error ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    return (
      data.content
        ?.filter((c) => c.type === 'text')
        .map((c) => c.text || '')
        .join('') || ''
    );
  }

  // OpenAI or any OpenAI-compatible provider (OpenRouter, Groq, DeepSeek, vLLM, etc.)
  const base = (env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI-compatible error ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return data.choices?.[0]?.message?.content || '';
}

async function openUpstreamStream(
  provider: string,
  env: Env,
  userPrompt: string
): Promise<{ res: Response; modelUsed: string }> {
  const model = env.LLM_MODEL || defaultModel(provider);

  if (provider === 'gemini') {
    const postGemini = async (m: string) => {
      const clean = m.replace(/^models\//, '');
      const base =
        env.LLM_BASE_URL ||
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          clean
        )}:streamGenerateContent?alt=sse`;
      const url = `${base}${base.includes('?') ? '&' : '?'}key=${encodeURIComponent(env.LLM_API_KEY)}`;
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.2 },
        }),
      });
    };

    let activeModel = model;
    let res = await postGemini(activeModel);
    if (res.status === 404 && !env.LLM_BASE_URL) {
      const discovered = await discoverGeminiModel(env.LLM_API_KEY);
      if (discovered && discovered !== activeModel) {
        activeModel = discovered;
        res = await postGemini(activeModel);
      }
    }
    if (!res.ok) throw new Error(`Gemini error ${res.status} (${activeModel}): ${await res.text()}`);
    return { res, modelUsed: activeModel };
  }

  if (provider === 'anthropic') {
    const url = env.LLM_BASE_URL || 'https://api.anthropic.com/v1/messages';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': env.LLM_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        temperature: 0.2,
        stream: true,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic error ${res.status}: ${await res.text()}`);
    return { res, modelUsed: model };
  }

  const base = (env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      stream: true,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI-compatible error ${res.status}: ${await res.text()}`);
  return { res, modelUsed: model };
}

function extractProviderDelta(provider: string, payload: string): string {
  try {
    const parsed = JSON.parse(payload);
    if (provider === 'gemini') {
      return (
        parsed?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p.text || '')
          .join('') || ''
      );
    }
    if (provider === 'anthropic') {
      if (parsed?.type === 'content_block_delta') {
        return parsed?.delta?.text || '';
      }
      return '';
    }
    return parsed?.choices?.[0]?.delta?.content || '';
  } catch {
    return '';
  }
}

function pipeUpstreamSse(
  upstream: Response,
  provider: string,
  headers: Record<string, string>,
  onComplete: (fullText: string) => void
): Response {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let fullText = '';

  const readable = new ReadableStream({
    async start(controller) {
      try {
        const reader = upstream.body?.getReader();
        if (!reader) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
          controller.close();
          return;
        }
        let buf = '';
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
            const delta = extractProviderDelta(provider, payload);
            if (delta) {
              fullText += delta;
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
            }
          }
        }
        if (fullText) onComplete(fullText);
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new Response(readable, {
    headers: {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  });
}

function streamTextAsSse(text: string, headers: Record<string, string>): Response {
  const encoder = new TextEncoder();
  const chunks = text.match(/[\s\S]{1,80}/g) || [''];
  const readable = new ReadableStream({
    start(controller) {
      for (const delta of chunks) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
      }
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
      controller.close();
    },
  });
  return new Response(readable, {
    headers: {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cors = corsHeaders(req, env);
    const url = new URL(req.url);

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === '/health' || url.pathname === '/') {
      return Response.json(
        {
          service: 'sgproject-proof-worker',
          provider: env.LLM_PROVIDER || 'gemini',
          cacheEnabled: Boolean(env.PROOF_CACHE),
          status: 'ok',
        },
        { headers: cors }
      );
    }

    if (url.pathname !== '/api/proof' || req.method !== 'POST') {
      return Response.json({ error: 'Not found' }, { status: 404, headers: cors });
    }

    if (!env.LLM_API_KEY) {
      return Response.json(
        { error: 'Worker secret LLM_API_KEY is not configured.' },
        { status: 500, headers: cors }
      );
    }

    let body: ProofRequest;
    try {
      body = (await req.json()) as ProofRequest;
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400, headers: cors });
    }

    if (!body.tag) {
      return Response.json({ error: 'Missing required field: tag' }, { status: 400, headers: cors });
    }

    const provider = (env.LLM_PROVIDER || 'gemini').toLowerCase();
    const level = body.level || 'standard';
    const sha = body.leanSha || 'main';
    const followHash = body.followUp ? await sha256Hex(body.followUp.trim().toLowerCase()) : 'base';
    const cacheKey = `proof:${body.tag}:${sha}:${level}:${followHash}`;

    // 1. Check Edge KV cache
    if (env.PROOF_CACHE) {
      const cached = await env.PROOF_CACHE.get(cacheKey);
      if (cached) {
        const hdrs = { ...cors, 'X-Cache': 'HIT', 'X-LLM-Provider': provider };
        if (body.stream) return streamTextAsSse(cached, hdrs);
        return Response.json({ proof: cached, cached: true, provider }, { headers: hdrs });
      }
    }

    // 2. Resolve Lean code (from payload or live GitHub fallback)
    let leanCode = (body.leanCode || '').trim();
    if (!leanCode && body.leanFile) {
      leanCode = await fetchLeanFromGitHub(body.leanFile, sha);
    }
    if (!leanCode) {
      return Response.json(
        { error: 'No Lean source provided or retrievable for this tag.' },
        { status: 400, headers: cors }
      );
    }

    // 3. Synthesize proof via configured provider (true upstream SSE streaming when stream=true)
    try {
      const prompt = buildUserPrompt(body, leanCode);
      if (body.stream) {
        const { res: upstream, modelUsed } = await openUpstreamStream(provider, env, prompt);
        const hdrs = {
          ...cors,
          'X-Cache': 'MISS',
          'X-LLM-Provider': `${provider}/${modelUsed}`,
        };
        return pipeUpstreamSse(upstream, provider, hdrs, (fullText) => {
          if (env.PROOF_CACHE && fullText) {
            ctx.waitUntil(
              env.PROOF_CACHE.put(cacheKey, fullText, { expirationTtl: 60 * 60 * 24 * 30 })
            );
          }
        });
      }

      const proof = await callProviderNonStreaming(provider, env, prompt);

      if (env.PROOF_CACHE && proof) {
        ctx.waitUntil(
          env.PROOF_CACHE.put(cacheKey, proof, { expirationTtl: 60 * 60 * 24 * 30 })
        );
      }

      const hdrs = { ...cors, 'X-Cache': 'MISS', 'X-LLM-Provider': provider };
      return Response.json({ proof, cached: false, provider }, { headers: hdrs });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream LLM request failed';
      return Response.json({ error: message }, { status: 502, headers: cors });
    }
  },
};
