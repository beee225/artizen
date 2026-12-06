/* Artizen customer layer. Loaded by the existing storefront; talks ONLY to the real backend (/api).
   Prices and payment status are never decided here: the server is the source of truth. */
(() => {
  const TK = 'aiz_token', tok = () => localStorage.getItem(TK);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const rs = p => '₹' + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: p % 100 ? 2 : 0 });
  const say = (m, ms) => (window.toast ? toast(m, ms || 4500) : alert(m));
  async function api(path, o = {}) {
    const r = await fetch('/api' + path, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(tok() ? { Authorization: 'Bearer ' + tok() } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
    let j = {}; try { j = await r.json(); } catch {}
    if (r.status === 401 && tok()) { localStorage.removeItem(TK); me = null; }
    if (!r.ok) throw new Error(j.error || (j.details ? Object.values(j.details).flat().join(', ') : 'Request failed'));
    return j;
  }
  let me = null, current = null, lastSync = new Date(0).toISOString(), timer = null;

  /* ---------- styles + shell ---------- */
  const css = document.createElement('style');
  css.textContent = `
  #azFab.float{position:fixed;left:14px;bottom:14px;z-index:60;border:1px solid rgba(255,255,255,.7);background:linear-gradient(135deg,rgba(255,255,255,.7),rgba(255,255,255,.35));color:var(--dk);border-radius:99px;padding:.6rem 1.1rem;font:600 .85rem 'DM Sans',sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(75,16,23,.2),inset 0 1px 0 rgba(255,255,255,.9);backdrop-filter:blur(14px) saturate(160%);-webkit-backdrop-filter:blur(14px) saturate(160%)}
  #azFab .azdot{position:absolute;right:7px;bottom:7px;width:10px;height:10px;border-radius:50%;background:#2e9e5b;border:2px solid #fff3ea;display:none}#azFab.in .azdot{display:block}
  #az{position:fixed;inset:0;z-index:90;display:none;align-items:flex-start;justify-content:center;overflow:auto;padding:16px;
    background:radial-gradient(55% 45% at 15% 10%,rgba(233,163,176,.55),transparent 70%),radial-gradient(50% 45% at 90% 15%,rgba(242,185,168,.55),transparent 70%),rgba(40,8,12,.45);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
  #az.on{display:flex}
  .azp{position:relative;overflow:hidden;color:var(--tx);width:min(720px,100%);padding:22px;margin:auto;border-radius:28px;
    background:linear-gradient(135deg,rgba(255,250,245,.78),rgba(255,240,230,.5));border:1px solid rgba(255,255,255,.8);
    box-shadow:0 20px 60px rgba(75,16,23,.28),inset 0 1px 0 rgba(255,255,255,.95);backdrop-filter:blur(22px) saturate(170%);-webkit-backdrop-filter:blur(22px) saturate(170%)}
  .azp::before{content:"";position:absolute;inset:0 0 auto 0;height:42%;background:linear-gradient(180deg,rgba(255,255,255,.4),transparent);pointer-events:none}
  .azp>*{position:relative}
  .azp h2,.azp h3{font-family:'Cormorant Garamond',serif;color:var(--dk);margin:0 0 6px}.azp h2{font-size:1.9rem}
  .azp .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between}
  .azp input,.azp textarea{width:100%;padding:.65rem .9rem;border:1px solid rgba(255,255,255,.85);border-radius:16px;background:rgba(255,255,255,.6);color:var(--tx);font:inherit;margin:4px 0 12px;box-shadow:inset 0 1px 3px rgba(60,10,15,.12);outline:none;backdrop-filter:blur(8px)}
  .azp input:focus,.azp textarea:focus{border-color:#b3343a;box-shadow:0 0 0 3px rgba(179,52,58,.2)}
  .azp label{font-size:.78rem;color:var(--tx2);display:block}
  .azb{position:relative;overflow:hidden;border:1px solid rgba(255,255,255,.4);background:linear-gradient(180deg,#b3343a 0%,#8a2328 48%,#6d1a20 100%);color:#fff;padding:.75rem 1.4rem;border-radius:99px;font:700 .9rem 'DM Sans',sans-serif;cursor:pointer;box-shadow:0 8px 20px rgba(138,35,40,.38),inset 0 1px 0 rgba(255,255,255,.45);transition:transform .15s}
  .azb::after{content:"";position:absolute;left:8%;right:8%;top:2px;height:42%;border-radius:99px;background:linear-gradient(180deg,rgba(255,255,255,.38),transparent);pointer-events:none}
  .azb:hover{transform:translateY(-1px)}
  .azb.g{background:rgba(255,255,255,.45);color:var(--ac);border:1px solid rgba(255,255,255,.85);box-shadow:inset 0 1px 0 rgba(255,255,255,.9)}.azb.g::after{display:none}.azb:disabled{opacity:.45;cursor:not-allowed}.azb.w{width:100%;margin-top:8px}
  .azc{background:linear-gradient(135deg,rgba(255,255,255,.55),rgba(255,255,255,.25));border:1px solid rgba(255,255,255,.8);border-radius:20px;padding:14px 16px;margin:12px 0;box-shadow:inset 0 1px 0 rgba(255,255,255,.9)}
  .azg{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:10px 0}
  .azg div{background:rgba(255,255,255,.5);border:1px solid rgba(255,255,255,.8);border-radius:16px;padding:10px 12px;font-size:.75rem;color:var(--tx2)}.azg b{display:block;font:700 1.3rem 'Cormorant Garamond',serif;color:var(--dk)}
  .azpill{display:inline-block;padding:2px 10px;border-radius:99px;font-size:.7rem;font-weight:700;background:rgba(255,255,255,.55);color:var(--dk);border:1px solid rgba(255,255,255,.85)}
  .azok{background:rgba(31,107,58,.16);color:#1f6b3a;border:1px solid rgba(31,107,58,.2);border-radius:16px;padding:12px 14px;font-weight:700;letter-spacing:.04em;margin:10px 0}
  .azp table{width:100%;border-collapse:collapse;font-size:.8rem}.azp td,.azp th{text-align:left;padding:7px;border-bottom:1px solid rgba(120,29,34,.12)}
  .azmuted{color:var(--tx2);font-size:.8rem}.azorder{cursor:pointer;transition:transform .15s}.azorder:hover{transform:translateY(-2px)}
  .azbrand{text-align:center;font:700 1.1rem 'Cormorant Garamond',serif;letter-spacing:.28em;color:var(--dk);margin-bottom:2px}`;
  document.head.appendChild(css);
  const root = document.createElement('div'); root.id = 'az'; root.innerHTML = '<div class="azp" id="azp"></div>'; document.body.appendChild(root);
  const fab = document.createElement('button'); fab.id = 'azFab'; fab.setAttribute('aria-label', 'My account'); fab.title = 'My account';
  const acts = document.querySelector('#top .acts'), cartBtn = document.getElementById('cartFab');
  if (acts) {   // top-right, right next to the cart
    fab.className = 'ib';
    fab.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg><i class="azdot"></i>';
    acts.insertBefore(fab, cartBtn || null);
  } else { fab.className = 'float'; fab.textContent = 'My Account'; document.body.appendChild(fab); }
  const sync = () => fab.classList.toggle('in', !!tok());
  const P = html => (document.getElementById('azp').innerHTML = html);
  const open = () => { root.classList.add('on'); startPoll(); };
  const close = () => { root.classList.remove('on'); current = null; clearInterval(timer); };
  root.addEventListener('click', e => { if (e.target === root) close(); });
  fab.onclick = () => { open(); tok() ? viewList() : viewAuth(); };

  /* ---------- auth ---------- */
  function viewAuth(after, mode = 'login') {
    sync();
    const reg = mode === 'register';
    P(`<div class="azbrand">ART i ZEN</div><div class="row"><h2>${reg ? 'Create your account' : 'Welcome back'}</h2><button class="azb g" data-x>✕</button></div><p class="azmuted" style="margin-bottom:12px">${reg ? 'Order gifts, approve quotations and pay securely.' : 'Sign in to track your orders and payments.'}</p>
    <form id="azf">${reg ? '<label>Full name<input name="name" required minlength="2"></label><label>Phone / WhatsApp<input name="phone" required pattern="[0-9+ ]{10,14}"></label>' : ''}
    <label>Email<input name="email" type="email" required></label><label>Password (min 8)<input name="password" type="password" required minlength="8"></label>
    <button class="azb w" type="submit">${reg ? 'Create account' : 'Sign in'}</button></form>
    <div style="display:flex;align-items:center;gap:10px;margin:14px 0" class="azmuted"><span style="flex:1;height:1px;background:var(--bd)"></span>or<span style="flex:1;height:1px;background:var(--bd)"></span></div><div id="azg" style="display:flex;justify-content:center;min-height:44px"></div>
    <p class="azmuted" style="margin-top:12px"><a href="#" data-sw>${reg ? 'Already have an account? Sign in' : 'New here? Create an account'}</a></p>`);
    const p = document.getElementById('azp');
    googleBtn(p.querySelector('#azg'), after);
    p.querySelector('[data-x]').onclick = close;
    p.querySelector('[data-sw]').onclick = e => { e.preventDefault(); viewAuth(after, reg ? 'login' : 'register'); };
    p.querySelector('#azf').onsubmit = async e => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
      try { const r = await api('/auth/' + (reg ? 'register' : 'login'), { method: 'POST', body: d }); localStorage.setItem(TK, r.token); me = null; await loadMe(); after ? after() : viewList(); }
      catch (x) { say(x.message); }
    };
  }
  const loadGIS = () => window.google?.accounts?.id ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  async function googleBtn(el, after) {   // Google returns a signed ID token; OUR server verifies it before issuing a session
    try {
      const c = await (await fetch('/api/config')).json(); if (!c.googleClientId) { el.remove(); return; }
      await loadGIS();
      google.accounts.id.initialize({ client_id: c.googleClientId, callback: async r => { try { const j = await api('/auth/google', { method: 'POST', body: { credential: r.credential } }); localStorage.setItem(TK, j.token); me = null; await loadMe(); after ? after() : viewList(); } catch (x) { say(x.message); } } });
      google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 280 });
    } catch { el.remove(); }
  }
  const loadMe = async () => (me ||= await api('/me'));

  /* ---------- place a real order from the storefront cart ---------- */
  const form = document.getElementById('of');
  if (form) {
    const box = document.createElement('div');
    box.innerHTML = `<p class="muted small" style="margin:8px 0 2px"><b>Delivery address</b> (needed for delivery)</p>
      <label>Address<input name="az_line" placeholder="House / street / area"></label><label>City<input name="az_city"></label><label>Pincode<input name="az_pin" pattern="[0-9]{6}" inputmode="numeric"></label>`;
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn'; btn.textContent = 'Place Order & Pay Advance After Quote';
    const submit = form.querySelector('button[type=submit]');
    form.insertBefore(box, submit); form.insertBefore(btn, submit);
    btn.onclick = () => placeOrder();
  }
  async function placeOrder() {
    if (!cart.length) return say('Add at least one product first.');
    if (!form.reportValidity()) return;
    if (!tok()) { open(); return viewAuth(placeOrder); }
    const d = new FormData(form), del = d.get('t') === 'Delivery';
    try {
      let addressId;
      if (del) {
        if (!d.get('az_line') || !d.get('az_city') || !/^\d{6}$/.test(d.get('az_pin') || '')) return say('Please enter your address, city and 6-digit pincode.');
        addressId = (await api('/me/addresses', { method: 'POST', body: { line1: d.get('az_line'), city: d.get('az_city'), state: 'Kerala', pincode: d.get('az_pin'), phone: String(d.get('p')).trim() } })).id;
      }
      const items = cart.map(c => ({ name: c.name, quantity: c.qty, variant: c.variation || undefined, customization: { notes: [c.notes, c.unit != null ? `Listed price: ${inr(c.unit * c.qty)}${c.from ? ' (from)' : ''}` : 'Quotation required'].filter(Boolean).join(' | ').slice(0, 1000) } }));
      const o = await api('/orders', { method: 'POST', body: { items, addressId, fulfilment: del ? 'DELIVERY' : 'PICKUP', requiredDate: d.get('d'), notes: String(d.get('m') || '').trim() || undefined } });
      api('/me', { method: 'PATCH', body: { phone: String(d.get('p')).trim() } }).catch(() => {});
      cart = []; save(); renderCart(); openCart(false);
      open(); viewOrder(o.code); say('Order ' + o.code + ' placed. We will send your quotation soon.', 6000);
    } catch (x) { say(x.message); }
  }

  /* ---------- orders ---------- */
  const FLOW = ['CONFIRMED', 'PREPARING', 'READY_FOR_DISPATCH', 'DISPATCHED', 'DELIVERED'];
  const balanceDue = o => { const i = FLOW.indexOf(o.orderStatus), need = o.balanceMilestone === 'BEFORE_PREPARATION' ? 0 : o.balanceMilestone === 'ON_DELIVERY' ? 3 : 2; return i >= need; };
  const pill = s => `<span class="azpill">${esc(String(s).replace(/_/g, ' '))}</span>`;
  async function viewList() {
    sync();
    current = null;
    P('<p class="azmuted">Loading…</p>');
    try {
      await loadMe(); const list = await api('/orders'); lastSync = new Date().toISOString();
      P(`<div class="row"><h2>My Orders</h2><span><button class="azb g" data-out>Sign out</button> <button class="azb g" data-x>✕</button></span></div><p class="azmuted">${esc(me.name)} · ${esc(me.email)}</p>
      ${list.length ? list.map(o => `<div class="azc azorder" data-c="${esc(o.code)}"><div class="row"><b>${esc(o.code)}</b><span>${pill(o.orderStatus)} ${pill(o.paymentStatus)}</span></div><div class="azmuted">${o.items.map(i => esc(i.nameSnapshot) + ' × ' + i.quantity).join(', ')}</div></div>`).join('') : '<p class="azmuted">No orders yet. Add products to your order and place it from the storefront.</p>'}`);
      const p = document.getElementById('azp'); p.querySelector('[data-x]').onclick = close;
      p.querySelector('[data-out]').onclick = () => { localStorage.removeItem(TK); me = null; close(); };
      p.querySelectorAll('[data-c]').forEach(el => el.onclick = () => viewOrder(el.dataset.c));
    } catch (x) { viewAuth(); say(x.message); }
  }
  async function viewOrder(code) {
    current = code;
    let o; try { o = await api('/orders/' + encodeURIComponent(code)); } catch (x) { return say(x.message); }
    await loadMe().catch(() => {});
    const q = o.quotations.find(x => x.id === o.currentQuotationId);
    const paid = o.advancePaid + o.balancePaid, left = Math.max(0, o.totalAmount - paid);
    let quote = '';
    if (o.orderStatus === 'SUBMITTED') quote = '<div class="azc">We are reviewing your order. Your quotation will appear here as soon as it is ready.</div>';
    else if (o.orderStatus === 'QUOTE_REJECTED') quote = '<div class="azc">You declined the last quotation. We will send an updated one shortly.</div>';
    else if (q && q.status === 'SENT' && o.orderStatus === 'QUOTED') {
      const adv = Math.floor((q.totalAmount * q.advancePercentage + 50) / 100);
      quote = `<div class="azc"><h3>Quotation v${q.version}</h3><div class="azg"><div>Total<b>${rs(q.totalAmount)}</b></div><div>Advance (${q.advancePercentage}%)<b>${rs(adv)}</b></div><div>Balance<b>${rs(q.totalAmount - adv)}</b></div></div>${q.note ? `<p>${esc(q.note)}</p>` : ''}
      <button class="azb" data-ap="${esc(q.id)}">APPROVE QUOTATION</button> <button class="azb g" data-rj="${esc(q.id)}">Decline</button></div>`;
    }
    let payBox = '';
    if (o.quotationApprovedAt) {
      let act;
      if (o.advancePaid < o.advanceAmount) act = `<button class="azb w" data-pay="ADVANCE">PAY ADVANCE – ${rs(o.advanceAmount - o.advancePaid)}</button>`;
      else if (left > 0) act = `<div class="azok">ADVANCE PAYMENT SUCCESSFUL</div><h3>REMAINING BALANCE – ${rs(left)}</h3><button class="azb w" data-pay="BALANCE" ${balanceDue(o) ? '' : 'disabled'}>PAY REMAINING BALANCE</button>${balanceDue(o) ? '' : '<p class="azmuted">The balance opens when your gift is ready for dispatch.</p>'}`;
      else act = '<div class="azok">PAYMENT COMPLETED</div>';
      payBox = `<div class="azc"><h3>Payment</h3><div class="azg"><div>Approved quotation<b>${rs(o.totalAmount)}</b></div><div>Advance (${o.advancePercentage}%)<b>${rs(o.advanceAmount)}</b></div><div>Amount paid<b>${rs(paid)}</b></div><div>Remaining<b>${rs(left)}</b></div></div>${act}</div>`;
    }
    const hist = o.payments.filter(p => p.paymentStatus !== 'CREATED');
    P(`<div class="row"><h2>Order ${esc(o.code)}</h2><span><button class="azb g" data-back>← Orders</button> <button class="azb g" data-x>✕</button></span></div>
      <p>${pill(o.orderStatus)} ${pill(o.paymentStatus)}</p>
      <div class="azc"><h3>Items</h3>${o.items.map(i => `<p><b>${esc(i.nameSnapshot)}</b>${i.variant ? ' (' + esc(i.variant) + ')' : ''} × ${i.quantity}${i.customization?.notes ? `<br><span class="azmuted">${esc(i.customization.notes)}</span>` : ''}</p>`).join('')}
      ${o.requiredDate ? `<p class="azmuted">Required by ${new Date(o.requiredDate).toLocaleDateString('en-IN')} · ${o.fulfilment === 'PICKUP' ? 'Pickup' : 'Delivery'}</p>` : ''}</div>
      ${quote}${payBox}
      <div class="azc"><h3>Payment history</h3>${hist.length ? `<table><tr><th>Date</th><th>Type</th><th>Amount</th><th>Status</th><th></th></tr>${hist.map(p => `<tr><td>${p.paidAt ? new Date(p.paidAt).toLocaleString('en-IN') : new Date(p.createdAt).toLocaleString('en-IN')}</td><td>${p.paymentType}</td><td>${rs(p.amount)}</td><td>${pill(p.paymentStatus)}</td><td>${p.paymentStatus === 'CAPTURED' ? `<button class="azb g" data-rc="${esc(p.id)}">Receipt</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="azmuted">No payments yet.</p>'}</div>
      <p class="azmuted">Amounts are set by Artizen and verified by our server. Payment is confirmed only after verification.</p>`);
    const p = document.getElementById('azp');
    p.querySelector('[data-x]').onclick = close; p.querySelector('[data-back]').onclick = viewList;
    p.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => pay(o, b.dataset.pay));
    p.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => respond(o.code, b.dataset.ap, 'APPROVE'));
    p.querySelectorAll('[data-rj]').forEach(b => b.onclick = () => { const reason = prompt('Optional: tell us what to change (price, items, date)') || undefined; respond(o.code, b.dataset.rj, 'REJECT', reason); });
    p.querySelectorAll('[data-rc]').forEach(b => b.onclick = () => receipt(b.dataset.rc));
  }
  async function respond(code, quotationId, decision, reason) {
    try { await api(`/orders/${encodeURIComponent(code)}/quotation`, { method: 'POST', body: { quotationId, decision, reason } }); say(decision === 'APPROVE' ? 'Quotation approved. You can now pay the advance.' : 'Quotation declined.'); }
    catch (x) { say(x.message); }
    viewOrder(code);
  }

  /* ---------- Razorpay (Test or Live keys come from the server) ---------- */
  const loadRz = () => window.Razorpay ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok; s.onerror = () => no(new Error('Could not load Razorpay checkout')); document.head.appendChild(s); });
  async function pay(o, type) {
    try {
      await loadRz();
      const t = type.toLowerCase(), c = await api(`/payments/create-${t}-order`, { method: 'POST', body: { order: o.code } });
      const rz = new Razorpay({ key: c.keyId, amount: c.amount, currency: c.currency, order_id: c.razorpayOrderId, name: 'ART i ZEN', description: `Order ${o.code} – ${type === 'ADVANCE' ? 'advance' : 'balance'}`, prefill: { name: me?.name, email: me?.email, contact: me?.phone || '' }, theme: { color: '#781D22' },
        // The browser callback only TRIGGERS verification. The server re-checks the signature and asks Razorpay for the real status.
        handler: async r => { try { await api(`/payments/verify-${t}-payment`, { method: 'POST', body: r }); say('Payment verified. Thank you!'); } catch (x) { say('We received your payment but could not verify it yet: ' + x.message + '. It will update automatically.', 8000); } viewOrder(o.code); },
        modal: { ondismiss: () => viewOrder(o.code) } });
      rz.on('payment.failed', r => say('Payment failed: ' + (r.error?.description || 'please try again'), 6000));
      rz.open();
    } catch (x) { say(x.message); }
  }
  async function receipt(id) {
    try {
      const r = await fetch('/api/payments/' + encodeURIComponent(id) + '/receipt', { headers: { Authorization: 'Bearer ' + tok() } });
      if (!r.ok) throw new Error('Receipt unavailable');
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'Artizen-receipt-' + id + '.html'; a.click();
    } catch (x) { say(x.message); }
  }

  /* ---------- sync with admin changes (polling) ---------- */
  function startPoll() {
    clearInterval(timer);
    timer = setInterval(async () => {
      if (!tok() || !root.classList.contains('on') || document.hidden) return;
      try {
        const r = await api('/orders/changes?since=' + encodeURIComponent(lastSync)); lastSync = r.now;
        if (r.orders.length) current && r.orders.some(o => o.code === current) ? viewOrder(current) : (!current && viewList());
      } catch {}
    }, 12000);
  }
  sync(); if (tok()) loadMe().catch(() => {});
})();
