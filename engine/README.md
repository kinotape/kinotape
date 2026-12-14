# KINOTAPE engine

Backend for Kinotape ($KINO): wallet sign-in, plans, daily quotas, public counters, **Ask** (your synth answers from the data
your browser gathered, and may ask the browser to run one read-only tool) and **TTS** (the synth's voice). Forked from the Koihood
engine; the paper-trading desk, agents, markets, candles, studio, arena, beat, playbook and ledger are gone.

**Live:** https://kinotape-engine.pages.dev/api/health. The site reaches it through its own `/api/*` and `/mcp` (site `_worker.js`
proxies everything it does not handle itself, visitor IP in `x-ow-ip`, trusted only when `cf-worker` names the site).

```
browser ──► kinotape.xyz / kinotape.pages.dev (Pages "kinotape", _worker.js: /api/rpc, /api/lifi/*, /api/prices, /config.js)
              └─ /api/*, /mcp ──► kinotape-engine.pages.dev (Pages "kinotape-engine", dist/_worker.js)
                                   bindings: DB = D1 "kinotape" (80482972-cf33-4e69-9069-13013988eac2), AI = Workers AI
                                   env: CONFIG_URL, SITE_DOMAIN, SESSION_SECRET (secret, generated once in memory)
```

## Routes

| route | |
|---|---|
| `GET /api/health` | `{ ok, engine, now, ai, db }` |
| `GET /api/plans` | tiers + daily limits (free 15 / holder 60 / pro 200 questions; watch 3 / 10 / 25; live Autopilot positions 0 / 3 / 10), burn-pass prices (`passes`), CA from the site's `config.js`, `note`. Edge-cached 60 s |
| `GET /api/stats` | public counters, total + today: `asksAnswered`, `xraysExplained`, `voicesPlayed`, `signIns`, `accounts`, AI neurons today. Edge-cached 15 s |
| `GET /api/tier/:address` | one address's tier from `balanceOf` (memo 60 s; balance only, never reveals linked wallets or passes) |
| `GET /api/synths`, `/api/synth/:a` | public synth profiles; each carries `badge` (Holder/Pro or null): the effective tier of the account the synth's own address is linked to (the synth signed the link), never taken from the profile |
| `POST /api/auth/nonce {address, purpose?}` | plain-text sign-in message (10 min, single use) |
| `POST /api/auth/verify {address, nonce, signature}` | personal_sign recovered with noble → `sy1.` HMAC session (7 days) + plan |
| `POST /api/auth/logout` | bumps the account's session version (all its tokens stop working) |
| `GET /api/me` | account, wallets, plan (`plan.tier` = effective tier = max(balance tier, burn pass); `plan.balanceTier` = summed `$KINO` `balanceOf` over linked wallets, cached 10 min), `tier`, `via`, `pass` {tier, until, tx} or null, `queuedPasses`, limits (incl. `autoLive`), `autopilot` {live, maxLive}, today's usage |
| `POST /api/pass/claim {tx}` | signed in. Burn pass: reads the receipt + block time on Robinhood Chain, `judgeBurn` (src/pure.js): status 1, a `$KINO` Transfer to `0x…dEaD` (or to the zero address = the token's own `burn()`) from a wallet linked to the account, amount ≥ `passHolderBurn` / `passProBurn` (site config.js, defaults 100,000 / 500,000), block ≤ 1 h old, tx never used (D1 primary key). Grants 24 h of Holder or Pro; a new pass starts when the account's same-or-higher pass ends (stacking) |
| `GET /api/pass/burns` | public: every claimed pass burn, newest first `{count, totalBurned, burns: [{tx, from, amount, pass, at, to, block, claimedAt, passUntil}]}`. Edge-cached 15 s |
| `POST /api/wallets/link`, `/unlink` | link more wallets to one account (each signs its own nonce) |
| `POST /api/ask {question, context, history, followup?}` | see below |
| `POST /api/tts {text}` | `audio/mpeg`: Aura 2 `theia` → Aura 1 `athena`; text normalised (addresses read as "the address ending in …", ≤ 360 chars); edge-cached 7 days by hash of voice + text |
| `POST /mcp` | read-only MCP (JSON-RPC 2.0): `balance`, `tx`, `token`, `plans`, `stats` |

Errors are always `{ error: { code, message, retryAfter?, … } }`. POSTs with a foreign `Origin` → 403. Rate limits per IP (memory):
GET 240/min, POST 60/min, ask 12/min, tts 20/min, nonce/verify 12/min, mcp 60/min.

## Ask

1. **Quota** (D1 `usage`, per UTC day): signed in = per account (Free 15, Holder 60, Pro 200); not signed in = 15 per connection
   (IP hashed with the day and the secret). Over the limit → `429 quota` with a plain message and `signIn: true` for visitors.
2. **Context sanitising** (`src/pure.js` `fit`/`clean`): drops `null`/`undefined`/`NaN`/`Infinity`/empty values and strings that
   carry them ("fee ≈ null ETH"), caps depth 5, 40 keys, 25 items, 400 chars per string, then tighter caps until the JSON is ≤ 7,000 chars.
3. **Tool routing.** Clear requests skip the model (`routeTool`): a tx hash → `tx`; X-ray words + a CA (or a `$SYMBOL` listed in
   `context.tokens`) → `xray`; approvals words + the connected wallet / synth / an address → `approvals`; balance words + an address
   → `balance`. Otherwise the model may answer with one JSON tool request (any common shape is parsed and validated).
   A tool reply is `{ tool: {tool, args}, say, followup }` and costs one question; the browser runs the tool and re-asks with
   `context.toolResult` + `followup` (single use, 15 min): that second call is free and cannot request another tool.
4. **Model**: `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (fallback `@cf/meta/llama-3.1-8b-instruct-fast`), temperature 0.3,
   240 tokens, the synth's voice in the system prompt (first person, calm, short, answers only from context, no price predictions,
   no buy/sell, no disclaimers, no verdict words).
5. **Answer checks** (`cleanAnswer`, `unknownNumbers`): markdown/emoji/exclamation marks out; any sentence with "financial
   advice", NFA, DYOR, "consult an advisor", "as an AI" or a null word is removed; full addresses/hashes shortened. Every number in
   the answer must appear in the context, question or history (exact, or as the leading digits of a context number for rounding).
   If not: one retry at temperature 0 naming the numbers; if that fails too, a fixed honest sentence (`checked: numbers_not_in_context`).
6. **No AI** (budget used, or Workers AI down): a facts-only answer from the tool result or X-ray summary, `model: "none"`.

## Free-plan budget

- **Workers AI: 10k neurons a day, account-wide (shared with every other project on this account).** The engine counts its own use
  in D1 (`ai|day`): 70B until 6,000, 8B until 8,500, then facts-only answers. An Ask ≈ 60–120 neurons on the 70B.
  Voice: Aura 2 ≈ 2.73 neurons per character (a 300-character answer ≈ 820), used while the day is under 5,000; then Aura 1
  (≈ 1.37 per character) until 8,500; then 503 → the browser's own voice. Cache hits cost nothing.
  MeloTTS was deprecated by Cloudflare on 2026-11-20 (error 5028) and is not in the chain.
- **D1**: one or two rows written per Ask (quota, counters), a few per sign-in. Public GETs are edge-cached.
- **Subrequests**: an Ask uses 0–1 (config.js) + 1–2 AI calls; tier reads 1 RPC batch.

## Files

| file | |
|---|---|
| `src/pure.js` | pure helpers (ES module, unit-tested): `clean`, `fit`, `parseTool`, `normTool`, `routeTool`, `cleanAnswer`, `unknownNumbers`, `speakable`, `sha256hex` |
| `src/base.js` | constants, responses, rate limits, site config, RPC, sign-in sessions, plans, quotas, counters, Workers AI budget |
| `src/ask.js` | the synth's system prompt, `/api/ask`, `/api/tts` |
| `src/api.js` | accounts, me, plans, tier, stats, MCP, router |
| `src/noble.js` | noble secp256k1 + keccak (MIT) |
| `build.py` | → `dist/_worker.js`, `dist/_routes.json`, `dist/index.html` |
| `schema.sql` | D1 schema (idempotent): `meta`, `accounts`, `wallets`, `nonces`, `usage`, `counters`, `followups`, `pub_receipts`, `pub_synths`, `pass_claims` |
| `tests/pure.test.mjs` | unit tests for `src/pure.js` |
| `tests/e2e.mjs` | live checks: `endpoints,auth,ask,tool,quota,tts,mcp,pass` (pass: a real old burn must be refused for age only) |
| `tests/local.mjs` | the built worker in Node with an in-memory SQLite D1 and the real chain: full burn-pass path (age, linking, grant, reuse, list, badge, expiry) |
| `../tools/engine_deploy.py` | creates D1 + project if missing, schema, bindings, env, build, syntax check, deploy, waits for Cloudflare's verdict, writes `engine_url.txt` |
| `../tools/engine_cf.py`, `engine_d1q.py` | Cloudflare API helper (token from the Keychain), one SQL statement on D1 |

## Commands

```bash
cd tools
python3 -I engine_deploy.py                      # build + deploy
python3 -I engine_deploy.py --ca 0x…             # tier test against another token; --ca clear to go back to config.js
python3 -I engine_deploy.py --env AI_FORCE_SMALL=1   # test the 8B fallback; --env AI_FORCE_SMALL= removes it
NODE=~/launch-kit/node-v22.23.4-darwin-x64/bin/node
$NODE ../engine/tests/pure.test.mjs
$NODE ../engine/tests/e2e.mjs endpoints,auth,mcp,pass      # ask/tool/quota/tts spend questions or neurons; delete the test accounts after
$NODE --no-warnings ../engine/tests/local.mjs             # no deploy, no real D1 writes
# pre-launch: clear test accounts and counters (schema stays)
for t in accounts wallets nonces usage counters followups pass_claims; do python3 -I engine_d1q.py "DELETE FROM $t"; done
```

## Honest limits

- The 10k daily neurons are shared with the other projects on this Cloudflare account; when they are gone Ask answers facts-only
  and the voice falls back to the browser.
- Tools run in the visitor's browser, so their results are what the browser sends; the engine treats them as data for the answer
  only (they never change quotas, plans or anything stored).
- The full launch X-ray runs only in the browser (`window.XRAY`); the MCP `token` tool gives name/symbol/decimals/supply only.
- Approvals are read from the address's last ≤ 150 sent transactions (Blockscout, browser only), then checked live with `allowance`.
