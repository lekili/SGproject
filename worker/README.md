# SGproject Proof Generation Worker

Provider-agnostic Cloudflare Worker powering live on-demand Lean 4 → mathematical proof synthesis and step expansion in SGproject's Proof Drawer.

## Setup & Deployment

```bash
cd worker
npm install

# 1. Choose any provider in wrangler.toml: gemini | anthropic | openai
#    (For OpenRouter / Groq / vLLM, set LLM_PROVIDER="openai" and LLM_BASE_URL)

# 2. Set your API key securely as a Cloudflare secret
npx wrangler secret put LLM_API_KEY

# 3. (Optional) Create an edge KV cache so identical proof requests are free & instant
npx wrangler kv namespace create PROOF_CACHE
# Paste the returned id into wrangler.toml

# 4. Deploy!
npm run deploy
```

Then set `PUBLIC_PROOF_WORKER_URL=https://sgproject-proof-worker.<your-subdomain>.workers.dev` in your GitHub repository Actions Variables so the GitHub Pages frontend connects automatically.
