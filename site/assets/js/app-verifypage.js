/* KINOTAPE — /verify: check a synth receipt or any personal_sign message, in this browser.
   Receipt = {v:1, synth, kind, data, at, sig}; the signed text is canonical JSON of everything but sig (keys sorted, no spaces),
   signed with EIP-191 by the synth's key. We recover the signer (lib/synth-key.js), show the content in plain words, and when the
   receipt names a transaction we read it from Robinhood Chain (public RPC) and compare who/what/how much.
   Opens /verify#r=<base64url> (or #<base64url>) straight away. Nothing pasted here is sent anywhere. Needs BX + SK. */
(() => {
  'use strict';
  const go = () => {
    const X = window.BX, SK = window.SK, root = document.querySelector('[data-verify]');
    if (!root) return;
    if (!X || !SK) { root.insertAdjacentHTML('beforeend', '<p class="bx-err">The checker did not load. Reload the page.</p>'); return; }
    const { $, $$, esc, I } = X;
    const TX = /^0x[0-9a-fA-F]{64}$/;
    const KIND = { create: 'Agent born', fund: 'Funds received', send: 'Sent from the agent', withdraw: 'Withdrawn to the owner', rules: 'Spend rules signed', xray: 'Launch X-ray signed' };
    const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9';
    let seq = 0, mode = 'r', lastCode = '';

    root.innerHTML = `<div class="syv-hero"><span class="sy-kick"><i></i>Verify · in your browser</span><h1 class="bx-h1">Check what an agent signed.</h1>
        <p class="bx-lead">Every agent signs a receipt for what it does. Paste one here and this page recovers the signer with the same EIP-191 math wallets use. Nothing you paste leaves your browser; only a named transaction is read from Robinhood Chain.</p></div>
      <div class="bx-seg syv-tabs" role="tablist"><button type="button" role="tab" data-mode="r" class="is-on">Agent receipt</button><button type="button" role="tab" data-mode="m">Signed message</button></div>
      <div class="syv-grid">
        <section class="sy-panel sy-ticks syv-in" data-pane="r">
          <label class="bx-lbl" for="syv-r">Receipt</label>
          <textarea class="bx-in bx-ta mono syv-ta" id="syv-r" rows="10" spellcheck="false" autocomplete="off" placeholder="Paste the receipt JSON, its code, or a kinotape.xyz/verify#r=… link"></textarea>
          <div class="sy-row"><button class="bx-btn bx-btn--ember" type="button" data-go>${I.shield}<span>Verify receipt</span></button><button class="bx-btn bx-btn--quiet" type="button" data-example>Try an EXAMPLE</button><button class="bx-btn bx-btn--quiet" type="button" data-clear>Clear</button></div>
          <p class="bx-fine">${I.info}<span>After a check, change any value in the box: the check runs again and fails, because the signature covers every character of the signed text.</span></p>
        </section>
        <section class="sy-panel syv-in" data-pane="m" hidden>
          <label class="bx-lbl" for="syv-m">Message (exactly as signed)</label>
          <textarea class="bx-in bx-ta mono syv-ta" id="syv-m" rows="6" spellcheck="false" autocomplete="off" placeholder="The text that was signed. Hex (0x…) is also tried as raw bytes."></textarea>
          <label class="bx-lbl" for="syv-s">Signature</label><input class="bx-in mono" id="syv-s" spellcheck="false" autocomplete="off" placeholder="0x… 65 bytes (130 hex characters)">
          <label class="bx-lbl" for="syv-a">Expected signer (optional)</label><input class="bx-in mono" id="syv-a" spellcheck="false" autocomplete="off" placeholder="0x… address">
          <div class="sy-row"><button class="bx-btn bx-btn--ember" type="button" data-gom>${I.shield}<span>Verify signature</span></button><button class="bx-btn bx-btn--quiet" type="button" data-exm>Try an EXAMPLE</button></div>
        </section>
        <section class="sy-panel syv-out" data-out aria-live="polite"></section>
      </div>
      <section class="sy-panel syv-how"><span class="sy-lbl">How the check works</span><ol>
        <li><b>The receipt.</b> <code>{v, agent, kind, data, at}</code> plus <code>sig</code>. <code>agent</code> is the agent's address on Robinhood Chain.</li>
        <li><b>The signed text.</b> Everything but <code>sig</code>, as canonical JSON: keys sorted, no spaces. The page shows it exactly.</li>
        <li><b>The signature.</b> EIP-191 personal_sign of that text. Recovering it must give the <code>agent</code> address, or the receipt was changed.</li>
        <li><b>The chain.</b> If <code>data.tx</code> names a transaction, we read it from Robinhood Chain and compare sender, recipient and amount. Check it yourself with any library, e.g. viem <code>recoverMessageAddress({ message, signature })</code>.</li></ol></section>`;

    const out = $('[data-out]', root), ta = $('#syv-r', root);
    const idle = () => { out.innerHTML = X.empty({ icon: I.shield, title: mode === 'r' ? 'Paste a receipt to check it' : 'Paste a message and its signature', text: mode === 'r' ? 'Open a receipt from your agent (Receipts → shield icon), paste one someone sent you, or try the EXAMPLE.' : 'Any EIP-191 personal_sign signature works: from a wallet, an agent, or a library.' }); };
    const face = (addr) => `<div class="sy-av syv-face"><canvas data-vf="${esc(addr)}" width="24" height="24" aria-hidden="true"></canvas></div>`;
    const paintFaces = () => $$('[data-vf]', out).forEach((c) => SK.drawFace(c, c.dataset.vf, { awake: true }));
    const addrLink = (a) => `<a class="mono" href="${X.addrUrl(a)}" target="_blank" rel="noopener">${esc(a)}</a>`;
    function val(k, v) {
      if (typeof v === 'string' && SK.isAddr(v)) return addrLink(SK.checksum(v));
      if (typeof v === 'string' && TX.test(v)) return `<a class="mono" href="${X.txUrl(v)}" target="_blank" rel="noopener">${esc(v)}</a>`;
      if (k === 'amount' || k === 'balance') return `<code>${esc(String(v))} ETH</code>`;
      if (Array.isArray(v) && v.every((x) => typeof x === 'string' && SK.isAddr(x))) return v.length ? v.map((x) => addrLink(SK.checksum(x))).join('<br>') : '<span class="sy-dimv">none</span>';
      if (v === '' || v == null) return '<span class="sy-dimv">none</span>';
      if (typeof v === 'object') return `<pre>${esc(JSON.stringify(v, null, 2))}</pre>`;
      if (typeof v === 'boolean') return v ? 'yes' : 'no';
      return esc(String(v));
    }
    const LABEL = { per: 'Per-action cap', daily: 'Daily cap', allowOn: 'Allow-list on', allow: 'Allowed', to: 'To', from: 'From', amount: 'Amount', tx: 'Transaction', nonce: 'Nonce', owner: 'Owner', name: 'Name', ca: 'Token', summary: 'Summary', balance: 'Balance after', seen: 'Seen by', symbol: 'Symbol', blocks: 'Blocks scanned' };

    /* ---------- receipt ---------- */
    async function check(input, o = {}) {
      const my = ++seq;
      const v = SK.verifyReceipt(input);
      if (!v.receipt && !v.ok) { out.innerHTML = bad('Not a receipt', v.reason); return; }
      const r = v.receipt, d = v.body ? v.body.data : r && r.data;
      const head = v.ok
        ? `<div class="syv-verdict is-ok">${face(v.signer)}<div><span class="sy-lbl">${I.check} Valid signature</span><h2>Signed by agent <span class="mono">${esc(X.short(v.signer, 6))}</span></h2><p>The signer recovered from the signature is the agent this receipt names. Nothing in the signed text was changed.</p></div></div>`
        : `<div class="syv-verdict is-bad"><span class="syv-mark">${I.x}</span><div><span class="sy-lbl">Not valid</span><h2>${v.code === 'WRONG_SIGNER' ? 'Signed, but not by this agent' : 'This receipt does not check out'}</h2><p>${esc(v.reason)}</p></div></div>`;
      const rows = [];
      if (r && typeof r === 'object') {
        if (r.kind) rows.push(['Kind', `${esc(KIND[r.kind] || r.kind)} <span class="sy-tag sy-tag--${esc(String(r.kind).replace(/[^a-z0-9_-]/g, ''))}">${esc(String(r.kind).toUpperCase())}</span>`]);
        if (r.at) rows.push(['Time', esc(X.utc(r.at)) + (isNaN(Date.parse(r.at)) ? '' : ` <span class="sy-dimv">· ${esc(X.ago(Date.parse(r.at)))}</span>`)]);
        if (SK.isAddr(r.synth)) rows.push(['Agent', addrLink(SK.checksum(r.synth))]);
        if (d && typeof d === 'object' && !Array.isArray(d)) for (const k of Object.keys(d)) rows.push([LABEL[k] || k, val(k, d[k])]);
        else if (d != null) rows.push(['Data', val('data', d)]);
      }
      const ex = o.example ? `<p class="syv-ex-banner"><b>EXAMPLE</b><span>Signed just now in this page by a throwaway key. Real receipts come from your agent.</span></p>` : '';
      out.innerHTML = `${ex}${head}
        ${rows.length ? `<dl class="syv-dl">${rows.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${x}</dd></div>`).join('')}</dl>` : ''}
        ${v.extra && v.extra.length ? `<p class="sy-warn">${I.alert}<span>Extra fields not covered by the signature (ignored): ${esc(v.extra.join(', '))}.</span></p>` : ''}
        <div data-txbox></div>
        ${v.text ? `<div class="syv-sec"><details><summary>Signed text (canonical JSON)</summary><pre>${esc(v.text)}</pre><div class="sy-row"><button class="bx-btn bx-btn--quiet bx-btn--xs" type="button" data-copy="${esc(v.text)}" data-copy-msg="Signed text copied">${I.copy}<span>Copy text</span></button></div></details>
          <details><summary>Signature</summary><pre>${esc(String(r.sig || ''))}</pre></details></div>
          <div class="sy-row">${v.ok ? `<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-share>${I.chain}<span>Copy link to this check</span></button>` : ''}<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-copy="${esc(JSON.stringify(r, null, 2))}" data-copy-msg="Receipt JSON copied">${I.copy}<span>Copy receipt</span></button></div>` : ''}`;
      paintFaces();
      lastCode = v.ok ? SK.packReceipt(r) : '';
      if (d && typeof d === 'object' && TX.test(String(d.tx || ''))) txCheck(my, r, d);
    }
    const bad = (t, why) => `<div class="syv-verdict is-bad"><span class="syv-mark">${I.x}</span><div><span class="sy-lbl">Not valid</span><h2>${esc(t)}</h2><p>${esc(why)}</p></div></div>`;

    async function txCheck(my, r, d) {
      const box = () => (my === seq ? $('[data-txbox]', out) : null);
      let b = box(); if (!b) return;
      b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span><ul class="syv-checks"><li class="wait"><i><span class="bx-spin"></span></i><span>Reading transaction ${esc(X.short(d.tx, 6))}…</span></li></ul></div>`;
      let tx, rc, blk = null;
      try {
        [tx, rc] = await Promise.all([SK.rpc('eth_getTransactionByHash', [d.tx]), SK.rpc('eth_getTransactionReceipt', [d.tx])]);
        if (rc && rc.blockNumber) blk = await SK.rpc('eth_getBlockByNumber', [rc.blockNumber, false]).catch(() => null);
      } catch (e) { b = box(); if (b) b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span>${X.errorBox({ message: 'Could not read the transaction: ' + SK.explain(e), code: e.code, retryAfter: e.retryAfter }, () => txCheck(++seq, r, d))}</div>`; return; }
      b = box(); if (!b) return;
      const li = (st, html) => `<li class="${st}"><i>${st === 'ok' ? I.check : st === 'bad' ? I.x : '…'}</i><span>${html}</span></li>`;
      const L = [];
      if (!tx) L.push(li('bad', `Not found on Robinhood Chain. It was never sent, it was dropped, or this node has not seen it yet. <a href="${X.txUrl(d.tx)}" target="_blank" rel="noopener">Open the explorer ${I.ext}</a>`));
      else {
        const when = blk && blk.timestamp ? ' · ' + X.utc(Number(SK.big(blk.timestamp))) : '';
        if (!rc) L.push(li('wait', 'Pending: sent, not in a block yet.'));
        else if (rc.status === '0x1') L.push(li('ok', `Succeeded in block <a class="mono" href="${X.EXP}/block/${Number(SK.big(rc.blockNumber))}" target="_blank" rel="noopener">${Number(SK.big(rc.blockNumber)).toLocaleString('en-US')}</a>${esc(when)}`));
        else L.push(li('bad', `Failed on-chain (reverted) in block ${Number(SK.big(rc.blockNumber)).toLocaleString('en-US')}${esc(when)}. Only gas was spent.`));
        const amt = d.amount != null ? SK.parseEth(String(d.amount)) : null, value = SK.big(tx.value);
        const eq = (a, b2) => SK.isAddr(a) && SK.isAddr(b2) && SK.sameAddr(a, b2);
        if (r.kind === 'send' || r.kind === 'withdraw') {
          L.push(li(eq(tx.from, r.synth) ? 'ok' : 'bad', eq(tx.from, r.synth) ? 'Sent by the agent itself.' : `Sent by ${esc(X.short(tx.from, 6))}, not by the agent this receipt names.`));
          if (SK.isAddr(d.to)) L.push(li(eq(tx.to, d.to) ? 'ok' : 'bad', eq(tx.to, d.to) ? 'Paid the recipient named in the receipt.' : `Paid ${esc(X.short(tx.to || '', 6))}, not the recipient in the receipt.`));
        } else if (r.kind === 'fund') {
          L.push(li(eq(tx.to, r.synth) ? 'ok' : 'bad', eq(tx.to, r.synth) ? 'Paid to the agent.' : `Paid to ${esc(X.short(tx.to || '', 6))}, not to the agent.`));
          if (SK.isAddr(d.from)) L.push(li(eq(tx.from, d.from) ? 'ok' : 'bad', eq(tx.from, d.from) ? 'Sent from the wallet named in the receipt.' : `Sent from ${esc(X.short(tx.from, 6))}, not the wallet in the receipt.`));
        }
        if (amt != null) L.push(li(value === amt ? 'ok' : 'bad', value === amt ? `Moved exactly ${esc(SK.fmtEth(value))} ETH, as the receipt says.` : `Moved ${esc(SK.fmtEth(value))} ETH; the receipt says ${esc(String(d.amount))} ETH.`));
      }
      b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span><ul class="syv-checks">${L.join('')}</ul></div>`;
      const vd = $('.syv-verdict.is-ok', out);
      if (vd && L.some((x) => x.startsWith('<li class="bad"'))) { // the signature is real, the claim about the chain is not
        vd.classList.replace('is-ok', 'is-warn');
        $('.sy-lbl', vd).innerHTML = `${I.alert} Signature valid · chain disagrees`;
        $('p', vd).textContent = 'The agent really signed this, but what it says does not match the transaction on Robinhood Chain. See the checks below.';
      }
    }

    /* ---------- plain message ---------- */
    function checkMsg() {
      const m = $('#syv-m', root).value, s = $('#syv-s', root).value.trim(), want = $('#syv-a', root).value.trim();
      ++seq;
      if (!s) { out.innerHTML = bad('No signature', 'Paste the signature (0x + 130 hex characters).'); return; }
      if (want && !SK.isAddr(want)) { out.innerHTML = bad('Expected signer is not an address', 'Use 0x followed by 40 hex characters, or leave it empty.'); return; }
      const tries = [['text', m]]; if (/^0x([0-9a-fA-F]{2})+$/.test(m.trim())) tries.push(['hex bytes', { raw: m.trim() }]);
      let got = [], err = null;
      for (const [how, msg] of tries) { try { got.push([how, SK.recoverMessage(msg, s)]); } catch (e) { err = e; } }
      if (!got.length) { out.innerHTML = bad('The signature does not recover', err ? err.message : 'Unknown error.'); return; }
      const hit = want ? got.find(([, a]) => SK.sameAddr(a, want)) : null;
      if (want && !hit) { out.innerHTML = bad('Not signed by that address', `The signature is valid math, but it recovers to ${got.map(([h, a]) => a + ' (as ' + h + ')').join(' or ')}, not ${SK.checksum(want)}. The message is different from what was signed, or another key signed it.`); return; }
      const [how, addr] = hit || got[0];
      out.innerHTML = `<div class="syv-verdict is-ok">${face(addr)}<div><span class="sy-lbl">${I.check} ${want ? 'Matches' : 'Recovered'}</span><h2>Signed by <span class="mono">${esc(X.short(addr, 6))}</span></h2><p>${want ? 'The signer is the address you expected.' : 'This is the address that signed the message. Add the expected signer above to compare.'}${tries.length > 1 ? ` The message was read as ${esc(how)}.` : ''}</p></div></div>
        <dl class="syv-dl"><div><dt>Signer</dt><dd>${addrLink(addr)}</dd></div><div><dt>Message</dt><dd><pre>${esc(m.length > 2000 ? m.slice(0, 2000) + '…' : m)}</pre></dd></div><div><dt>Bytes</dt><dd class="mono">${esc(String(how === 'text' ? new TextEncoder().encode(m).length : (m.trim().length - 2) / 2))}</dd></div></dl>`;
      paintFaces();
    }

    /* ---------- wiring ---------- */
    const setMode = (m) => { mode = m; $$('[data-mode]', root).forEach((b) => b.classList.toggle('is-on', b.dataset.mode === m)); $$('[data-pane]', root).forEach((p) => { p.hidden = p.dataset.pane !== m; }); idle(); };
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.mode) setMode(b.dataset.mode);
      else if ('go' in b.dataset) { if (!ta.value.trim()) { out.innerHTML = bad('Nothing to check', 'Paste a receipt first.'); return; } check(ta.value); }
      else if ('clear' in b.dataset) { ta.value = ''; idle(); if (location.hash) history.replaceState(null, '', location.pathname); }
      else if ('example' in b.dataset) {
        const k = SK.newKey(), r = SK.makeReceipt(k, 'xray', { ca: LTNS, symbol: 'LTNS', summary: 'EXAMPLE: about 241M of 1B left the launch curve in the first 2 s; first pool transfer at +187 s.' });
        ta.value = JSON.stringify(r, null, 2); check(r, { example: true });
      }
      else if ('share' in b.dataset) { if (!lastCode) return; const u = location.origin + '/verify#r=' + lastCode; const ok = await X.copy(u); X.toast(ok ? 'Link copied: anyone can re-check this receipt.' : 'Copy failed.'); }
      else if ('gom' in b.dataset) checkMsg();
      else if ('exm' in b.dataset) {
        const k = SK.newKey(), msg = 'EXAMPLE · I am the agent ' + SK.address(k) + ' and I signed this at ' + new Date().toISOString();
        $('#syv-m', root).value = msg; $('#syv-s', root).value = SK.signMessage(k, msg); $('#syv-a', root).value = SK.address(k); checkMsg();
      }
    });
    let t = null;
    ta.addEventListener('input', () => { clearTimeout(t); if (!out.querySelector('.syv-verdict')) return; t = setTimeout(() => { if (ta.value.trim()) check(ta.value); else idle(); }, 350); });

    // a receipt in the hash: #r=<code> or #<code>
    const fromHash = () => {
      const h = location.hash.replace(/^#/, ''), code = (h.match(/(?:^|&)r=([A-Za-z0-9_-]+)/) || [])[1] || (/^[A-Za-z0-9_-]{40,}$/.test(h) ? h : '');
      if (!code) return false;
      if (mode !== 'r') setMode('r');
      let r = null; try { r = SK.readReceipt(code); } catch (e) {}
      ta.value = r ? JSON.stringify(r, null, 2) : code; check(r || code); return true;
    };
    addEventListener('hashchange', fromHash);
    if (!fromHash()) idle();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
