/* KINOTAPE: small shared helpers for pages built on core.js (window.HDR): plan tiers, token logos, numbers, a tiny RPC reader.
   TIERS are the defaults shown before /api/plans answers (the engine's numbers win once it does). Thresholds come from config. */
(() => {
  'use strict';
  const CFG = window.KINOTAPE || {};
  const TIERS = [
    { id: 'free', name: 'Free', min: 0, questions: 5, agents: 1, review: false },
    { id: 'holder', name: 'Holder', min: Number(CFG.holderMin) || 1000000, questions: 40, agents: 3, review: true },
    { id: 'pro', name: 'Pro', min: Number(CFG.proMin) || 5000000, questions: 150, agents: 10, review: true },
  ];
  TIERS.forEach((t) => { t.runs = t.questions; });  // older pages read .runs
  const num = (v, dp = 0) => { const n = Number(v); return Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: dp }) : '–'; };
  const compact = (v) => { const n = Number(v); if (!Number.isFinite(n)) return '–'; if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B'; if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M'; if (n >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K'; return num(n, n < 10 ? 4 : 0); };
  const short = (a, k = 6) => (a ? String(a).slice(0, k) + '…' + String(a).slice(-4) : '–');
  const tierFor = (bal) => { let t = TIERS[0]; TIERS.forEach((x) => { if (Number(bal) >= x.min) t = x; }); return t; };
  const stockLogo = (sym) => '/assets/stocks/' + encodeURIComponent(String(sym || '').toUpperCase()) + '.png';

  /* read-only JSON-RPC against Robinhood Chain: publicnode first (the official host is DNS-blocked by some ISPs) */
  const RPCS = (CFG.rpc && CFG.rpc.length ? CFG.rpc : ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org']).slice(0, 3);
  async function rpc(method, params, timeout = 9000) {
    let last;
    for (const u of RPCS) {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), timeout);
      try {
        const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: ctl.signal });
        const j = await r.json(); clearTimeout(to);
        if (j.error) throw new Error(j.error.message || 'rpc error');
        return j.result;
      } catch (e) { clearTimeout(to); last = e; }
    }
    throw last || new Error('rpc unreachable');
  }
  const pad = (a) => String(a).toLowerCase().replace(/^0x/, '').padStart(64, '0');
  /** ERC-20 balanceOf(holder) on token, as a JS number of whole tokens + the block it was read at */
  async function balanceOf(token, holder) {
    const [raw, dec, block] = await Promise.all([
      rpc('eth_call', [{ to: token, data: '0x70a08231' + pad(holder) }, 'latest']),
      rpc('eth_call', [{ to: token, data: '0x313ce567' }, 'latest']).catch(() => '0x12'),
      rpc('eth_blockNumber', []).catch(() => null),
    ]);
    const d = Number(BigInt(dec && dec !== '0x' ? dec : '0x12'));
    const v = BigInt(raw && raw !== '0x' ? raw : '0x0');
    const whole = Number(v / 10n ** BigInt(d)) + Number(v % 10n ** BigInt(d)) / 10 ** d;
    return { value: whole, block: block ? Number(BigInt(block)) : null };
  }

  window.HDR = { TIERS, tierFor, num, compact, short, stockLogo, rpc, balanceOf };
})();
