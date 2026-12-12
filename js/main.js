/* ========== I18N ========== */
// Languages: fr at the root, every other one in its own folder (en/, de/, es/, it/, nl/).
// Texts come from the French/English dictionaries below; other languages load
// js/i18n-<lang>.js first, which overrides them (window.ROLF_I18N) and falls back to English.
const LANGS = ['fr', 'en', 'de', 'es', 'it', 'nl'];
const LANG = LANGS.includes(document.documentElement.lang) ? document.documentElement.lang : 'fr';
const BASE_LANG = LANG === 'fr' ? 'fr' : 'en';
const I18N = window.ROLF_I18N || {};
const SITE_ROOT = LANG === 'fr' ? '' : '../';
const tr = (key, en, fr) => (I18N.misc && I18N.misc[key]) || (BASE_LANG === 'en' ? en : fr);

const STR = BASE_LANG === 'en' ? {
  remove: 'Remove',
  catalogUnavailable: 'Catalogue temporarily unavailable.',
  prev: '← Previous',
  next: 'Next →',
  searchLoading: 'Loading catalogue…',
  searchNoResults: q => `No results for “${q}”.`,
  searchSeeAll: q => `See all results for “${q}” →`,
  newsletterThanks: '✓ Thank you!',
  newsletterSubscribe: 'Subscribe',
  copied: '✓ Copied!',
  prevImg: 'Previous photo',
  nextImg: 'Next photo',
  size: 'Size',
  checkoutSoon: 'Online payment opens very soon. In the meantime, email us at contact@maisonrolf.com to order.',
  checkoutError: 'Payment could not be started. Please try again, or email us at contact@maisonrolf.com.',
  checkoutLoading: 'Redirecting to secure payment…',
} : {
  remove: 'Retirer',
  catalogUnavailable: 'Catalogue momentanément indisponible.',
  prev: '← Précédent',
  next: 'Suivant →',
  searchLoading: 'Chargement du catalogue…',
  searchNoResults: q => `Aucun résultat pour « ${q} ».`,
  searchSeeAll: q => `Voir tous les résultats pour « ${q} » →`,
  newsletterThanks: '✓ Merci !',
  newsletterSubscribe: "S'inscrire",
  copied: '✓ Copié !',
  prevImg: 'Photo précédente',
  nextImg: 'Photo suivante',
  size: 'Taille',
  checkoutSoon: 'Le paiement en ligne ouvre très bientôt. En attendant, écrivez-nous à contact@maisonrolf.com pour commander.',
  checkoutError: "Le paiement n'a pas pu démarrer. Réessayez, ou écrivez-nous à contact@maisonrolf.com.",
  checkoutLoading: 'Redirection vers le paiement sécurisé…',
};
if (I18N.STR) Object.assign(STR, I18N.STR);

/* ========== CART STATE ========== */
// Each line is { ref, size, name, price, qty, img }. Lines saved before refs existed can't be paid for: drop them.
let cart = (() => {
  try { return JSON.parse(localStorage.getItem('rolf_cart') || '[]').filter(i => i && i.ref); } catch (e) { return []; }
})();

function saveCart() { localStorage.setItem('rolf_cart', JSON.stringify(cart)); }

/* ========== WISHLIST (localStorage, per-visitor) ========== */
function rolfGetWishlist() {
  try { return JSON.parse(localStorage.getItem('rolf_wishlist') || '[]'); } catch (e) { return []; }
}
function rolfIsWished(ref) { return rolfGetWishlist().includes(ref); }
function rolfToggleWish(ref, btn) {
  let list = rolfGetWishlist();
  const on = !list.includes(ref);
  list = on ? [...list, ref] : list.filter(r => r !== ref);
  try { localStorage.setItem('rolf_wishlist', JSON.stringify(list)); } catch (e) {}
  // every heart of this product on the page follows (card, product page…)
  document.querySelectorAll(`[data-wish="${CSS.escape(ref)}"]`).forEach(b => { b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  if (btn) { btn.classList.toggle('active', on); btn.setAttribute('aria-pressed', String(on)); }
  rolfWishBadge();
  rolfToast(on ? tr('wishAdded', 'Added to your wishlist', 'Ajouté à vos favoris') : tr('wishRemoved', 'Removed from your wishlist', 'Retiré de vos favoris'));
  if (document.getElementById('wishPanel')?.classList.contains('open')) rolfRenderWishlist();
}
function rolfWishBadge() {
  const n = rolfGetWishlist().length;
  document.querySelectorAll('#wishCount').forEach(el => { el.textContent = n; el.hidden = !n; });
}
function rolfToast(text) {
  let t = document.getElementById('rolfToast');
  if (!t) { t = document.createElement('div'); t.id = 'rolfToast'; t.className = 'rolf-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 1800);
}
/* The wishlist panel (heart in the header): saved products, add to cart or remove */
function rolfWishPanel() {
  let panel = document.getElementById('wishPanel');
  if (panel) return panel;
  panel = document.createElement('aside');
  panel.id = 'wishPanel';
  panel.className = 'cart-sidebar wish-panel';
  panel.setAttribute('aria-label', tr('wishTitle', 'My wishlist', 'Mes favoris'));
  panel.innerHTML = `<div class="cart-hdr"><h2>${escapeHtml(tr('wishTitle', 'My wishlist', 'Mes favoris'))}</h2><button class="cart-hdr-close" type="button" aria-label="✕">✕</button></div><div class="cart-body" id="wishBody"></div>`;
  const overlay = document.createElement('div');
  overlay.className = 'cart-overlay wish-overlay';
  document.body.append(overlay, panel);
  const close = () => { panel.classList.remove('open'); overlay.classList.remove('open'); document.body.style.overflow = ''; };
  panel.querySelector('.cart-hdr-close').onclick = close;
  overlay.onclick = close;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel.classList.contains('open')) close(); });
  return panel;
}
async function rolfRenderWishlist() {
  const body = document.getElementById('wishBody');
  if (!body) return;
  const refs = rolfGetWishlist();
  if (!refs.length) { body.innerHTML = `<div class="cart-empty"><div class="cart-empty-icon"><span data-icon="heart"></span></div><p>${escapeHtml(tr('wishEmpty', 'Your wishlist is empty. Tap the ♡ of a product to save it here.', 'Votre liste de favoris est vide. Touchez le ♡ d\'un produit pour le garder ici.'))}</p></div>`; renderIcons(body); return; }
  body.innerHTML = `<p class="cart-empty">${escapeHtml(STR.searchLoading || '…')}</p>`;
  const list = await loadCatalog();
  const byRef = new Map(list.map(p => [p.ref, p]));
  const items = refs.map(r => byRef.get(r)).filter(Boolean);   // products no longer on sale are not shown
  body.innerHTML = items.map(p => {
    const img = productImageSrc(p);
    const ring = p.type === 'bagues';
    return `<div class="cart-item">
      <a href="${rolfProductHref(p)}" class="cart-item-link"><img class="cart-item-img" src="${rolfThumb(img)}" data-full="${img}" alt="${escapeHtml(localizedName(p))}" onerror="${ROLF_THUMB_ERR}" /></a>
      <div class="cart-item-info">
        <a href="${rolfProductHref(p)}" class="cart-item-name">${escapeHtml(localizedName(p))}</a>
        <div class="cart-item-price">${formatPriceEUR(p.price)}</div>
        ${ring ? `<a class="wish-add" href="${rolfProductHref(p)}">${escapeHtml(tr('wishChoose', 'Choose a size', 'Choisir la taille'))} →</a>`
               : `<button type="button" class="wish-add" data-ref="${escapeHtml(p.ref)}">${escapeHtml(tr('wishAdd', 'Add to cart', 'Ajouter au panier'))}</button>`}
      </div>
      <button class="cart-item-del" type="button" data-del="${escapeHtml(p.ref)}" title="${escapeHtml(tr('wishRemove', 'Remove', 'Retirer'))}">✕</button>
    </div>`;
  }).join('') || `<p class="cart-empty">${escapeHtml(tr('wishEmpty', 'Your wishlist is empty. Tap the ♡ of a product to save it here.', 'Votre liste de favoris est vide. Touchez le ♡ d\'un produit pour le garder ici.'))}</p>`;
  body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => rolfToggleWish(b.dataset.del));
  body.querySelectorAll('button.wish-add').forEach(b => b.onclick = () => {
    const p = byRef.get(b.dataset.ref);
    if (!p) return;
    document.getElementById('wishPanel')?.classList.remove('open');
    document.querySelector('.wish-overlay')?.classList.remove('open');
    addToCart(localizedName(p), p.price, null, p.img, p.ref, '', 1, p.last_one ? 1 : 0);
  });
}
function rolfOpenWishlist() {
  const panel = rolfWishPanel();
  panel.classList.add('open');
  document.querySelector('.wish-overlay')?.classList.add('open');
  document.body.style.overflow = 'hidden';
  rolfRenderWishlist();
}
document.getElementById('hdrWishBtn')?.addEventListener('click', rolfOpenWishlist);
rolfWishBadge();

/* Welcome code (newsletter): ROLF10-XXXXXX, 10 % off the items; referral code PARRAIN-XXXXXX:
   10 € off a signed-in customer's first order from 80 €. Both checked again at payment. */
const PROMO_RX = /^(ROLF10|PARRAIN)-[A-Z0-9]{6}$/;
const PROMO_RATE = 0.10;
const REFERRAL_OFF = 10, REFERRAL_MIN = 80;
// Loyalty: 100 points = 5 € (same rule as supabase/functions/create-checkout)
const POINTS_STEP = 100, POINTS_STEP_EUR = 5;
function rolfPromoDiscount(promo, total) {
  if (!promo || !total) return 0;
  if (promo.startsWith('PARRAIN-')) return total >= REFERRAL_MIN ? REFERRAL_OFF : 0;
  return Math.round(total * PROMO_RATE * 100) / 100;
}
// Session of the signed-in customer (kept by the account library in this browser). The payment
// function asks Supabase who it really is: a copied or forged token gives nothing.
function rolfAuthToken() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!/^sb-.+-auth-token$/.test(k)) continue;
      const v = JSON.parse(localStorage.getItem(k) || 'null');
      if (v && v.access_token && (!v.expires_at || v.expires_at * 1000 > Date.now())) return v.access_token;
    }
  } catch (e) {}
  return '';
}
let rolfPoints = null;          // balance of the signed-in customer (null = unknown / not signed in)
async function rolfLoadPoints() {
  const tok = rolfAuthToken();
  if (!tok) { rolfPoints = null; return; }
  try {
    const r = await fetch(ROLF_DB + 'loyalty_balances?select=balance', { headers: { apikey: ROLF_DB_KEY, Authorization: 'Bearer ' + tok } });
    const rows = r.ok ? await r.json() : null;
    rolfPoints = rows ? Math.floor(Number(rows[0]?.balance || 0)) : null;
  } catch (e) { rolfPoints = null; }
  updateCartUI();
}
function rolfUsePoints() { try { return localStorage.getItem('rolf_use_points') === '1'; } catch (e) { return false; } }
function rolfSetUsePoints(on) { try { on ? localStorage.setItem('rolf_use_points', '1') : localStorage.removeItem('rolf_use_points'); } catch (e) {} updateCartUI(); }
function rolfPointsSteps(total) {
  if (!rolfPoints || rolfPoints < POINTS_STEP) return 0;
  return Math.max(0, Math.min(Math.floor(rolfPoints / POINTS_STEP), Math.floor((total - 1) / POINTS_STEP_EUR)));
}
function rolfRenderPoints(ftr, total, promo) {
  let box = document.getElementById('cartPoints');
  const steps = rolfPointsSteps(total);
  if (rolfPoints === null || rolfPoints < POINTS_STEP) { if (box) box.remove(); return 0; }
  if (!box) {
    box = document.createElement('div');
    box.id = 'cartPoints';
    box.className = 'cart-points';
    const pr = document.getElementById('cartPromo');
    ftr.insertBefore(box, pr ? pr.nextSibling : ftr.firstChild);
  }
  const on = rolfUsePoints() && !promo && steps > 0;
  const eur = steps * POINTS_STEP_EUR;
  const state = [rolfPoints, steps, on, promo].join('|');
  if (box.dataset.state !== state) {
    box.dataset.state = state;
    box.innerHTML = promo
      ? `<span class="cart-points-note">${escapeHtml(tr('pointsOne', 'Your points can be used instead of a discount code (one benefit per order).', 'Vos points sont utilisables à la place du code de réduction (un seul avantage par commande).'))}</span>`
      : `<label><input type="checkbox"${on ? ' checked' : ''}${steps ? '' : ' disabled'} onchange="rolfSetUsePoints(this.checked)"> ${escapeHtml(tr('pointsUse', 'Use my points', 'Utiliser mes points'))} <small>(${rolfPoints} pts)</small></label>`
        + (on ? `<span class="cart-promo-amount">−${formatPriceEUR(eur)}</span>` : '');
  }
  return on ? eur : 0;
}
if (rolfAuthToken()) document.addEventListener('DOMContentLoaded', rolfLoadPoints);
function rolfGetPromo() { try { return localStorage.getItem('rolf_promo') || ''; } catch (e) { return ''; } }
function rolfSetPromo(code) { try { code ? localStorage.setItem('rolf_promo', code) : localStorage.removeItem('rolf_promo'); } catch (e) {} }
async function rolfApplyPromo() {
  const input = document.getElementById('cartPromoInput');
  const code = (input?.value || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!PROMO_RX.test(code)) { rolfCartMsg(tr('promoBad2', 'This code is not valid (format ROLF10-XXXXXX or PARRAIN-XXXXXX).', "Ce code n'est pas valide (format ROLF10-XXXXXX ou PARRAIN-XXXXXX)."), true); return; }
  // Checked right away by the payment function (exists, not used, referral rules), nothing is created
  if (CHECKOUT_ENABLED && cart.length) {
    rolfCartMsg(tr('promoChecking', 'Checking the code…', 'Vérification du code…'));
    try {
      const tok = rolfAuthToken();
      const res = await fetch(CHECKOUT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
        body: JSON.stringify({ items: cart.map(i => ({ ref: i.ref, size: i.size || '', qty: i.qty })), zone: document.getElementById('cartShipZone')?.value || 'FR', lang: LANG, promo: code, validateOnly: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && res.status < 500) { rolfCartMsg(data.error || tr('promoBad2', 'This code is not valid.', "Ce code n'est pas valide."), true); return; }
    } catch (e) { /* payment function unreachable: the code is checked again at payment */ }
  }
  rolfSetPromo(code);
  rolfCartMsg('');
  updateCartUI();
}
function rolfRemovePromo() { rolfSetPromo(''); updateCartUI(); }
function rolfRenderPromo(ftr, promo, discount) {
  let box = document.getElementById('cartPromo');
  if (!box) {
    box = document.createElement('div');
    box.id = 'cartPromo';
    box.className = 'cart-promo';
    const fs = document.getElementById('cartFreeShip');      // above the delivery and total lines
    ftr.insertBefore(box, fs ? fs.nextSibling : ftr.firstChild);
  }
  const state = promo + '|' + discount.toFixed(2);
  if (box.dataset.state === state) return;
  box.dataset.state = state;
  box.innerHTML = promo
    ? `<span>${escapeHtml(tr('promoApplied', 'Code', 'Code'))} <strong>${escapeHtml(promo)}</strong> (${promo.startsWith('PARRAIN-') ? escapeHtml(tr('promoReferral', 'referral, −€10 from €80, account required', 'parrainage, −10 € dès 80 €, compte client requis')) : '−10 %'})</span><span class="cart-promo-amount">−${formatPriceEUR(discount)}</span><button type="button" class="cart-promo-del" onclick="rolfRemovePromo()" aria-label="✕">✕</button>`
    : `<details><summary>${escapeHtml(tr('promoAsk', 'Have a discount code?', 'Vous avez un code de réduction ?'))}</summary><div class="cart-promo-form"><input id="cartPromoInput" placeholder="ROLF10-XXXXXX" autocomplete="off" onkeydown="if(event.key==='Enter'){event.preventDefault();rolfApplyPromo()}" /><button type="button" onclick="rolfApplyPromo()">${escapeHtml(tr('promoApply', 'Apply', 'Appliquer'))}</button></div></details>`;
}

function updateCartUI() {
  const total = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const count = cart.reduce((s, i) => s + i.qty, 0);

  document.querySelectorAll('#cartCount').forEach(el => el.textContent = count);
  const countEl = document.getElementById('cartItemCount');
  if (countEl) countEl.textContent = count;
  const zoneSel = document.getElementById('cartShipZone');
  // Default delivery zone: France on the French site, neighbouring Europe elsewhere (until the visitor picks one)
  if (zoneSel && !zoneSel.dataset.init) {
    zoneSel.dataset.init = '1';
    zoneSel.innerHTML = SHIP_ZONES.map(z => `<option value="${z}">${escapeHtml(rolfShipZoneLabel(z))}</option>`).join('');
    let saved = null;
    try { saved = localStorage.getItem('rolf_ship_zone'); } catch (e) {}
    if (saved === 'EU1' || saved === 'EU2') saved = 'EU';       // zone names used for a few hours on 11/12/2026
    zoneSel.value = SHIP_ZONES.includes(saved) ? saved : (LANG === 'fr' ? 'FR' : 'EU');
    zoneSel.addEventListener('change', () => { try { localStorage.setItem('rolf_ship_zone', zoneSel.value); } catch (e) {} });
  }
  const zone = zoneSel?.value || 'FR';
  const shipping = rolfShippingCost(total, zone);
  // Under the zone: the countries it covers, or « on quote »; the order button follows
  if (zoneSel) {
    let info = document.getElementById('cartShipInfo');
    if (!info) {
      info = document.createElement('p');
      info.id = 'cartShipInfo';
      info.className = 'cart-ship-info';
      zoneSel.closest('label')?.insertAdjacentElement('afterend', info);
    }
    info.textContent = SHIPPING[zone]?.quote
      ? tr('zoneQuote', 'Other countries, overseas territories, islands and Scandinavia: delivery on quote. Send us your cart and destination, we reply quickly with the cost.', 'Autres pays, DOM-TOM, îles et Scandinavie : livraison sur devis. Envoyez-nous votre panier et votre destination, nous vous répondons rapidement avec le coût du transport.')
      : rolfZoneCountries(zone) + (SHIPPING[zone]?.customs ? ' — ' + tr('customsNote', 'customs duties and local taxes may be charged on delivery.', 'droits de douane et taxes locales éventuels à la charge du destinataire.') : '');
    const go = document.querySelector('#cartFtr .btn-gold');
    if (go) {
      if (!go.dataset.label) go.dataset.label = go.textContent;
      go.textContent = SHIPPING[zone]?.quote ? tr('askQuote', 'Ask for a quote →', 'Demander un devis →') : go.dataset.label;
    }
  }
  // Free-delivery progress (like Amazon): how much is left to reach the threshold
  const ftrEl = document.getElementById('cartFtr');
  if (ftrEl) {
    let fs = document.getElementById('cartFreeShip');
    if (!fs) {
      fs = document.createElement('div');
      fs.id = 'cartFreeShip';
      fs.className = 'cart-freeship';
      ftrEl.insertBefore(fs, ftrEl.firstChild);
    }
    const from = (SHIPPING[zone] || {}).freeFrom;
    if (from && cart.length) {
      const left = from - total;
      fs.innerHTML = left > 0
        ? `${escapeHtml(tr('freeShipLeft', 'Add', 'Plus que'))} <strong>${formatPriceEUR(left)}</strong> ${escapeHtml(tr('freeShipLeft2', 'for free delivery in France', 'pour la livraison offerte'))}<span class="bar"><span style="width:${Math.min(100, Math.round(total / from * 100))}%"></span></span>`
        : `<strong>✓ ${escapeHtml(tr('freeShipDone', 'Free delivery in France', 'Livraison offerte'))}</strong><span class="bar"><span style="width:100%"></span></span>`;
      fs.style.display = '';
    } else fs.style.display = 'none';
  }
  const shipEl = document.getElementById('cartShipCost');
  if (shipEl) shipEl.textContent = SHIPPING[zone]?.quote ? tr('onQuote', 'On quote', 'Sur devis') : shipping === 0 ? tr('free', 'Free', 'Offerte') : formatPriceEUR(shipping);
  const promo = rolfGetPromo();
  let discount = cart.length ? rolfPromoDiscount(promo, total) : 0;
  if (ftrEl) rolfRenderPromo(ftrEl, promo, discount);
  if (ftrEl && cart.length) discount += rolfRenderPoints(ftrEl, total, promo);
  const totalEl = document.getElementById('cartTotal');
  if (totalEl) totalEl.textContent = formatPriceEUR(total - discount + (cart.length ? shipping : 0));

  const body = document.getElementById('cartBody');
  const empty = document.getElementById('cartEmpty');
  const ftr = document.getElementById('cartFtr');
  if (!body) return;

  if (cart.length === 0) {
    if (empty) empty.style.display = '';
    if (ftr) ftr.style.display = 'none';
    body.querySelectorAll('.cart-item').forEach(el => el.remove());
    return;
  }
  if (empty) empty.style.display = 'none';
  if (ftr) ftr.style.display = '';

  body.querySelectorAll('.cart-item').forEach(el => el.remove());
  cart.forEach((item, idx) => {
    const div = document.createElement('div');
    div.className = 'cart-item';
    const imgSrc = item.img ? `${SITE_ROOT}images/products/${encodeURIComponent(item.img)}` : PLACEHOLDER_IMAGES.montres[0];
    div.innerHTML = `
      <a href="${rolfProductHref(item.ref)}" class="cart-item-link"><img class="cart-item-img" src="${rolfThumb(imgSrc)}" data-full="${imgSrc}" alt="${escapeHtml(item.name)}" onerror="${ROLF_THUMB_ERR}this.onerror=null;this.src='${PLACEHOLDER_IMAGES.montres[0]}'" /></a>
      <div class="cart-item-info">
        <a href="${rolfProductHref(item.ref)}" class="cart-item-name">${escapeHtml(item.name)}</a>
        ${item.size ? `<div class="cart-item-size">${STR.size} ${escapeHtml(item.size)}</div>` : ''}
        <div class="cart-item-price">${formatPriceEUR(item.price)}</div>
        <div class="cart-item-qty">
          <button class="qty-ctrl" onclick="changeQty(${idx}, -1)">−</button>
          <span class="qty-num">${item.qty}</span>
          <button class="qty-ctrl" onclick="changeQty(${idx}, 1)">+</button>
        </div>
      </div>
      <button class="cart-item-del" onclick="removeFromCart(${idx})" title="${STR.remove}">✕</button>
    `;
    body.appendChild(div);
  });
}

// max: pieces known to be in stock (1 for « last one »), so the cart never holds more
function addToCart(name, price, btn, img, ref, size, qty, max) {
  if (!ref) ref = (img || '').replace(/\.jpg$/i, '');
  size = size || '';
  qty = Math.max(1, parseInt(qty, 10) || 1);
  max = parseInt(max, 10) || 0;
  const existing = cart.find(i => i.ref === ref && (i.size || '') === size);
  const item = existing || { ref, size, name, price, qty: 0, img };
  if (max) item.max = max;
  const want = item.qty + qty;
  const cap = Math.min(item.max || CART_MAX_QTY, CART_MAX_QTY);
  item.qty = Math.min(want, cap);
  if (!existing) cart.push(item);
  saveCart(); updateCartUI();
  if (want > cap) rolfCartMsg(cap < CART_MAX_QTY ? rolfStockLimitMsg(item.max) : rolfQtyLimitMsg(), true);

  if (btn) {
    const label = btn.textContent;
    btn.textContent = '✓';
    btn.style.background = '#27ae60';
    setTimeout(() => { btn.textContent = label; btn.style.background = ''; }, 1200);
  }
  openCart();
}

/* Shipping rules — keep in sync with supabase/functions/create-checkout/index.ts.
   Same grid as Ocarat (standard home delivery). Prices are final (no VAT is charged: art. 293 B);
   outside the EU, customs duties may be asked to the customer on delivery. USA: unavailable. */
const SHIPPING = {
  FR: { cost: 7.90, freeFrom: 70, countries: ['FR', 'MC'] },
  BE: { cost: 6.90, freeFrom: null, countries: ['BE'] },
  EU: { cost: 15.00, freeFrom: null, countries: ['AT', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'] },
  CH: { cost: 18.00, freeFrom: null, countries: ['CH', 'LI'], customs: true },
  EUX: { cost: 18.00, freeFrom: null, countries: ['GB', 'NO', 'IS', 'TR', 'RS', 'SM', 'AD', 'ME', 'AL', 'MK', 'BA'], customs: true },
  DOM: { cost: 25.08, freeFrom: null, countries: ['GP', 'MQ', 'GF', 'RE', 'YT', 'PF', 'PM', 'BL', 'MF'], customs: true },
  AM: { cost: 35.00, freeFrom: null, countries: ['CA', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE', 'UY'], customs: true },
  AS: { cost: 35.00, freeFrom: null, countries: ['CN', 'JP', 'IN', 'SG', 'AE', 'SA', 'HK', 'KR', 'TW', 'TH', 'MY', 'QA', 'KW', 'BH', 'OM'], customs: true },
  PAC: { cost: 49.00, freeFrom: null, countries: ['NC', 'AU', 'NZ', 'PH', 'WF'], customs: true },
  WORLD: { quote: true },
};
const SHIP_ZONES = ['FR', 'BE', 'EU', 'CH', 'EUX', 'DOM', 'AM', 'AS', 'PAC', 'WORLD'];
function rolfShipZoneLabel(z) {
  const L = {
    FR: tr('zoneFR', 'France — €7.90, free from €70', 'France — 7,90 €, offerte dès 70 €'),
    BE: tr('zoneBE', 'Belgium — €6.90', 'Belgique — 6,90 €'),
    EU: tr('zoneEU', 'European Union — €15.00', 'Union européenne — 15,00 €'),
    CH: tr('zoneCH', 'Switzerland — €18.00', 'Suisse — 18,00 €'),
    EUX: tr('zoneEUX', 'Europe outside the EU (UK, Norway…) — €18.00', 'Europe hors UE (Royaume-Uni, Norvège…) — 18,00 €'),
    DOM: tr('zoneDOM', 'French overseas — €25.08', 'Outre-mer — 25,08 €'),
    AM: tr('zoneAM', 'Americas (except USA) — €35.00', 'Amériques (hors USA) — 35,00 €'),
    AS: tr('zoneAS', 'Asia & Middle East — €35.00', 'Asie et Moyen-Orient — 35,00 €'),
    PAC: tr('zonePAC', 'Pacific — €49.00', 'Pacifique — 49,00 €'),
    WORLD: tr('zoneWORLD', 'Other countries — on quote', 'Autres pays — sur devis'),
  };
  return L[z];
}
const ROLF_COUNTRY_NAMES = { fr: { FR: 'France', MC: 'Monaco' } };
function rolfZoneCountries(z) {
  const c = (SHIPPING[z] || {}).countries || [];
  let names;
  try { const dn = new Intl.DisplayNames([LANG], { type: 'region' }); names = c.map(x => dn.of(x)); }
  catch (e) { names = c.map(x => (ROLF_COUNTRY_NAMES.fr[x] || x)); }
  return names.join(', ');
}
/* Estimated delivery window, shown on the product page (like Amazon). Business days, from the
   shipping times of retours.html / CGV — keep in line with leadDays and SHIPPING.days in
   supabase/functions/create-checkout/index.ts. France for the French site, EU for the others. */
const SHIP_DAYS = { FR: [2, 4], BE: [2, 4], EU: [5, 8], CH: [5, 8], EUX: [5, 8], DOM: [5, 7], AM: [3, 8], AS: [5, 7], PAC: [5, 10] };
function rolfLeadDays(p) {
  if (p.availability === 'order' || p.availability === 'preorder') return 15;
  return { 'jackie-gold': 15, 'orus-bijoux': 10 }[p.brand_slug] || 0;
}
function rolfAddBusinessDays(date, n) {
  const d = new Date(date);
  while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n--; }
  return d;
}
function rolfShowDeliveryEstimate(p) {
  const note = document.getElementById('productStockNote');
  if (!note) return;
  let el = document.getElementById('productDelivery');
  const noDate = p.availability === 'preorder' && !/^\d{4}-\d{2}-\d{2}$/.test(p.restock || '');   // no promise without a restock date
  if ((p.availability || 'in') === 'out' || noDate) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('p');
    el.id = 'productDelivery';
    el.className = 'product-delivery';
    note.insertAdjacentElement('afterend', el);
  }
  const zone = LANG === 'fr' ? 'FR' : 'EU';
  let start = new Date(); start.setHours(0, 0, 0, 0);
  let lead = rolfLeadDays(p);
  if (p.availability === 'preorder' && /^\d{4}-\d{2}-\d{2}$/.test(p.restock || '')) {
    const r = new Date(p.restock + 'T00:00:00');
    if (r > start) { start = r; lead = 0; }
  }
  const locale = { fr: 'fr-FR', en: 'en-GB', de: 'de-DE', es: 'es-ES', it: 'it-IT', nl: 'nl-NL' }[LANG] || 'en-GB';
  const fmt = d => d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const [a, b] = SHIP_DAYS[zone];
  const from = fmt(rolfAddBusinessDays(start, lead + a)), to = fmt(rolfAddBusinessDays(start, lead + b));
  el.innerHTML = `<span data-icon="truck"></span> ${escapeHtml(tr('deliveryEst', 'Estimated EU delivery:', 'Livraison estimée en France :'))} <strong>${escapeHtml(from)} – ${escapeHtml(to)}</strong>`;
  renderIcons(el);
}

function rolfShippingCost(subtotal, zone) {
  const s = SHIPPING[zone] || SHIPPING.FR;
  if (s.quote) return 0;
  return s.freeFrom !== null && subtotal >= s.freeFrom ? 0 : s.cost;
}

/* Shipping and return terms for Google (Product structured data). Keep in line with
   SHIPPING above, retours.html and scripts/build_product_pages.py (offer_extras). */
const ROLF_EU_COUNTRIES = [...SHIPPING.BE.countries, ...SHIPPING.EU.countries];
function rolfOfferExtras(price) {
  const rate = (value, countries) => ({
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value, currency: 'EUR' },
    shippingDestination: countries.map(c => ({ '@type': 'DefinedRegion', addressCountry: c })),
  });
  return {
    shippingDetails: SHIP_ZONES.filter(z => !SHIPPING[z].quote).map(z => rate(rolfShippingCost(price, z), SHIPPING[z].countries)),
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: ['FR', ...ROLF_EU_COUNTRIES],
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 30,
      returnMethod: 'https://schema.org/ReturnByMail',
      returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
    },
  };
}

/* ========== CHECKOUT (Stripe Checkout via a Supabase Edge Function) ==========
   The function re-reads every price from data/products.json on the live site, so the
   amounts sent from this browser are never trusted. Set CHECKOUT_ENABLED to true once
   the function is deployed with the Stripe keys (see docs/STRIPE.md). */
const CHECKOUT_ENABLED = true;
const CHECKOUT_ENDPOINT = 'https://yuyfurkzeomniwynfjyj.supabase.co/functions/v1/create-checkout';

function rolfCartMsg(text, isError) {
  const ftr = document.getElementById('cartFtr');
  if (!ftr) return;
  let el = document.getElementById('cartMsg');
  if (!el) {
    el = document.createElement('p');
    el.id = 'cartMsg';
    el.className = 'cart-msg';
    ftr.insertBefore(el, ftr.querySelector('.btn'));
  }
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle('error', !!isError);
}

async function rolfCheckout(btn) {
  if (!cart.length) return;
  const zoneNow = document.getElementById('cartShipZone')?.value || 'FR';
  if (SHIPPING[zoneNow]?.quote) {          // delivery on quote: the cart goes to the contact form, no payment
    const lines = cart.map(i => `- ${i.name} (${tr('refShort', 'ref.', 'réf.')} ${i.ref}${i.size ? ', ' + STR.size + ' ' + i.size : ''}) x${i.qty}`).join('\n');
    const msg = tr('quoteMsg', 'Hello, I would like a delivery quote for:', 'Bonjour, je souhaite un devis de livraison pour :') + '\n' + lines + '\n' + tr('quoteDest', 'Destination (country, city): ', 'Destination (pays, ville) : ');
    try { sessionStorage.setItem('rolf_quote_msg', msg); } catch (e) {}
    location.href = 'contact.html?devis=1';
    return;
  }
  if (!CHECKOUT_ENABLED) { rolfCartMsg(STR.checkoutSoon); return; }
  const zone = document.getElementById('cartShipZone')?.value || 'FR';
  btn.disabled = true;
  if (await rolfRefreshCart()) { btn.disabled = false; return; }   // price or stock changed: show it first
  rolfCartMsg(STR.checkoutLoading);
  try {
    const res = await fetch(CHECKOUT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(rolfAuthToken() ? { Authorization: 'Bearer ' + rolfAuthToken() } : {}) },
      body: JSON.stringify({ items: cart.map(i => ({ ref: i.ref, size: i.size || '', qty: i.qty })), zone, lang: LANG, promo: rolfGetPromo(),
        usePoints: !rolfGetPromo() && rolfUsePoints() && rolfPointsSteps(cart.reduce((s, i) => s + i.price * i.qty, 0)) > 0 }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) throw new Error(data.error || 'checkout');
    // kept for the confirmation page (« review the items you bought »)
    try { localStorage.setItem('rolf_last_order', JSON.stringify(cart.map(i => ({ ref: i.ref, name: i.name, img: i.img })))); } catch (e) {}
    window.location.href = data.url;
  } catch (e) {
    rolfCartMsg(e.message && e.message !== 'checkout' ? e.message : STR.checkoutError, true);
    btn.disabled = false;
  }
}

// Same limit as the payment function (supabase/functions/create-checkout): 10 of each item
const CART_MAX_QTY = 10;
function rolfQtyLimitMsg() {
  return tr('qtyLimit', 'Maximum 10 of each item per order.', 'Maximum 10 exemplaires par article et par commande.');
}

/* The cart keeps the price seen when the item was added. Before showing or paying, re-read the
   catalogue (same rules as the payment function): new price → updated and said; item no longer
   on sale → removed and said. Returns true if something changed. */
async function rolfRefreshCart() {
  if (!cart.length) return false;
  const list = await loadCatalog();
  if (!list.length) return false;            // catalogue unreachable: the payment function checks anyway
  const byRef = new Map(list.map(p => [p.ref, p]));
  const notes = [];
  let changed = false;
  cart = cart.filter(i => {
    const p = byRef.get(i.ref);
    if (!p) { notes.push(tr('cartGone', '“{name}” is no longer available and was removed.', "« {name} » n'est plus disponible : il a été retiré du panier.").replace('{name}', i.name)); changed = true; return false; }
    if (Math.round(p.price * 100) !== Math.round(i.price * 100)) {
      notes.push(tr('cartPrice', 'The price of “{name}” is now {price}.', 'Le prix de « {name} » est maintenant de {price}.').replace('{name}', i.name).replace('{price}', formatPriceEUR(p.price)));
      i.price = p.price; changed = true;
    }
    if (i.qty > CART_MAX_QTY) { i.qty = CART_MAX_QTY; changed = true; }
    return true;
  });
  if (changed) { saveCart(); updateCartUI(); rolfCartMsg(notes.join(' '), true); }
  return changed;
}

function rolfStockLimitMsg(n) {
  return n === 1 ? tr('stockLimit1', 'Only one piece left in stock.', "Il ne reste qu'une pièce en stock.")
                 : tr('stockLimitN', 'Maximum quantity in stock reached.', 'Quantité maximale en stock atteinte.');
}

function changeQty(idx, delta) {
  if (delta > 0 && cart[idx].max && cart[idx].qty >= cart[idx].max) { rolfCartMsg(rolfStockLimitMsg(cart[idx].max), true); return; }
  if (delta > 0 && cart[idx].qty >= CART_MAX_QTY) { rolfCartMsg(rolfQtyLimitMsg(), true); return; }
  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  saveCart(); updateCartUI();
}

function removeFromCart(idx) {
  cart.splice(idx, 1);
  saveCart(); updateCartUI();
}

/* ========== CART SIDEBAR ========== */
function openCart() {
  rolfRefreshCart();
  document.getElementById('cartSidebar')?.classList.add('open');
  document.getElementById('cartOverlay')?.classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeCart() {
  document.getElementById('cartSidebar')?.classList.remove('open');
  document.getElementById('cartOverlay')?.classList.remove('open');
  document.body.style.overflow = '';
}

document.getElementById('cartBtn')?.addEventListener('click', openCart);
document.getElementById('cartClose')?.addEventListener('click', closeCart);
document.getElementById('cartOverlay')?.addEventListener('click', closeCart);

/* ========== HEADER SCROLL ========== */
const header = document.getElementById('header');
window.addEventListener('scroll', () => {
  if (header) header.classList.toggle('scrolled', window.scrollY > 60);
}, { passive: true });

/* ========== HERO PARALLAX ========== */
const hero = document.getElementById('hero');
if (hero) {
  setTimeout(() => hero.classList.add('loaded'), 100);
}

/* ========== MOBILE MENU ========== */
const mobileMenu = document.getElementById('mobileMenu');
const menuBtn = document.getElementById('menuBtn');
const menuClose = document.getElementById('menuClose');

function openMenu() {
  mobileMenu?.classList.add('open');
  menuBtn?.classList.add('active');
  document.body.style.overflow = 'hidden';
}
function closeMenu() {
  mobileMenu?.classList.remove('open');
  menuBtn?.classList.remove('active');
  document.body.style.overflow = '';
}
menuBtn?.addEventListener('click', openMenu);
menuClose?.addEventListener('click', closeMenu);
mobileMenu?.querySelectorAll('a').forEach(a => a.addEventListener('click', closeMenu));

function rolfToggleNavGroup(btn) {
  btn.closest('.mobile-nav-group')?.classList.toggle('open');
}

/* ========== SEARCH ========== */
const searchOverlay = document.getElementById('searchOverlay');
document.getElementById('searchBtn')?.addEventListener('click', () => {
  searchOverlay?.classList.add('open');
  document.getElementById('searchInput')?.focus();
});
// The ✕ in the search field: first clears what was typed (and the results), then closes
document.getElementById('searchClose')?.addEventListener('click', () => {
  const input = document.getElementById('searchInput');
  if (input && input.value) {
    input.value = '';
    renderSearchResults('');
    input.focus();
    return;
  }
  searchOverlay?.classList.remove('open');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && searchOverlay?.classList.contains('open')) searchOverlay.classList.remove('open');
});
searchOverlay?.addEventListener('click', e => { if (e.target === searchOverlay) searchOverlay.classList.remove('open'); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { searchOverlay?.classList.remove('open'); closeCart(); closeMenu(); }
});

/* ========== PRODUCT TABS ========== */
const tabBtns = document.querySelectorAll('.tab-btn');

tabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    tabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const filter = btn.dataset.filter;

    // read at click time: the cards are redrawn once the catalogue has loaded
    document.querySelectorAll('.product-card[data-cat]').forEach(card => {
      const cat = card.dataset.cat.split(' ');
      const show = filter === 'all' || cat.includes(filter);
      card.style.display = show ? '' : 'none';
    });
  });
});

/* ========== SCROLL REVEAL ========== */
const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach((entry, i) => {
    if (entry.isIntersecting) {
      setTimeout(() => entry.target.classList.add('visible'), i * 80);
      revealObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));

/* ========== FORMS: newsletter + contact, saved in Supabase (supabase/messages.sql) ========== */
// Visitors can only ADD a row (row level security): nothing can be read back from the site.
const ROLF_DB = 'https://yuyfurkzeomniwynfjyj.supabase.co/rest/v1/';
const ROLF_DB_KEY = 'sb_publishable_tLP59OmTBrU7nK-_aF4QXQ_HuPA3laN';   // public key, made for browsers
async function rolfSaveRow(table, row) {
  const res = await fetch(ROLF_DB + table, {
    method: 'POST',
    headers: { apikey: ROLF_DB_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(row),
  });
  return res.status;   // 201 saved, 409 already there (newsletter), anything else: not saved
}

// Newsletter: the database adds the address and returns its personal welcome code
// (supabase/messages.sql → subscribe_newsletter). The code is also kept for the cart.
async function handleNewsletter(e) {
  e.preventDefault();
  const form = e.target;
  const input = form.querySelector('input');
  const btn = form.querySelector('button');
  const label = STR.newsletterSubscribe;
  btn.disabled = true;
  let out = null;
  try {
    const res = await fetch(ROLF_DB + 'rpc/subscribe_newsletter', {
      method: 'POST',
      headers: { apikey: ROLF_DB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_email: input.value.trim(), p_lang: LANG }),
    });
    if (res.ok) out = await res.json();
  } catch (err) {}
  let box = form.parentElement.querySelector('.nl-code');
  if (!box) { box = document.createElement('div'); box.className = 'nl-code'; form.insertAdjacentElement('afterend', box); }
  btn.disabled = false;
  if (!out || (!out.code && out.new !== false)) {
    btn.textContent = tr('nlError', 'Not saved — try again', 'Non enregistré — réessayez');
    btn.style.background = '#b3261e';
    setTimeout(() => { btn.textContent = label; btn.style.background = ''; }, 3500);
    box.textContent = '';
    return;
  }
  input.value = '';
  btn.textContent = out.new ? STR.newsletterThanks : tr('nlAlready', '✓ Already subscribed', '✓ Déjà inscrit');
  btn.style.background = '#27ae60';
  setTimeout(() => { btn.textContent = label; btn.style.background = ''; }, 3500);
  if (!out.code) {   // already subscribed: for privacy the code is only shown once, at sign-up
    box.innerHTML = `<p>${escapeHtml(tr('nlKnown', 'This address is already subscribed. Your welcome code was shown when you signed up.', 'Cette adresse est déjà inscrite. Votre code de bienvenue vous a été affiché lors de votre inscription.'))}</p>`;
    return;
  }
  if (out.used) {
    box.innerHTML = `<p>${escapeHtml(tr('nlCodeUsed', 'Your welcome code has already been used.', 'Votre code de bienvenue a déjà été utilisé.'))}</p>`;
    return;
  }
  rolfSetPromo(out.code);
  updateCartUI();
  box.innerHTML = `<p>${escapeHtml(tr('nlCode', 'Your -10% code:', 'Votre code -10 % :'))} <strong class="nl-code-value">${escapeHtml(out.code)}</strong></p>`
    + `<p class="nl-code-note">${escapeHtml(tr('nlCodeNote', 'Already added to your cart. Valid once, on items (excluding delivery).', 'Déjà ajouté à votre panier. Valable une fois, sur les articles (hors livraison).'))}</p>`;
}

// Under every newsletter form: what the address is used for, unsubscribing, link to the privacy section (GDPR)
(function rolfNewsletterInfo() {
  document.querySelectorAll('form.newsletter-form').forEach(form => {
    if (form.parentElement.querySelector('.nl-legal')) return;
    const p = document.createElement('p');
    p.className = 'nl-legal';
    p.innerHTML = escapeHtml(tr('nlLegal', 'Our news and offers by email. Unsubscribe at any time with the link in each email.', 'Nos nouveautés et offres par email. Désinscription à tout moment par le lien présent dans chaque email.'))
      + ` <a href="${SITE_ROOT}${LANG === 'fr' ? '' : LANG + '/'}mentions-legales.html#donnees-personnelles">${escapeHtml(tr('nlLegalMore', 'Personal data', 'Données personnelles'))}</a>`;
    form.insertAdjacentElement('afterend', p);
  });
})();

async function handleContact(e) {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button[type="submit"]');
  const label = btn.innerHTML;
  const [first, last, email] = form.querySelectorAll('input:not([name="website"])');
  const subject = form.querySelector('select');
  const message = form.querySelector('textarea');
  let note = form.querySelector('.form-result');
  if (!note) { note = document.createElement('p'); note.className = 'form-result'; btn.insertAdjacentElement('afterend', note); }
  const fail = (text, field) => { note.className = 'form-result error'; note.textContent = text; field?.focus(); };
  // Same rules as the database (supabase/messages.sql): a clear message instead of « try again »
  if (!first.value.trim() || !last.value.trim()) return fail(tr('contactNames', 'Please enter your first and last name.', 'Indiquez votre prénom et votre nom.'), !first.value.trim() ? first : last);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim()) || email.value.trim().length > 200) return fail(tr('contactBadEmail', 'Incomplete email address: please check it (e.g. marie@example.com).', 'Adresse email incomplète : vérifiez-la (ex. marie@exemple.com).'), email);
  if (message.value.trim().length < 2) return fail(tr('contactShort', 'Your message is too short.', 'Votre message est trop court.'), message);
  if (message.value.trim().length > 5000) return fail(tr('contactLong', 'Your message is too long (5,000 characters maximum).', 'Votre message est trop long (5 000 caractères maximum).'), message);
  // Invisible field only robots fill in: they are shown « sent », nothing is saved or emailed
  if (form.querySelector('input[name="website"]')?.value) {
    form.reset();
    note.className = 'form-result ok';
    note.textContent = tr('contactOk', '✓ Message sent. We reply within 24 business hours.', '✓ Message envoyé. Nous vous répondons sous 24 h ouvrées.');
    return;
  }
  btn.disabled = true;
  btn.textContent = tr('sending', 'Sending…', 'Envoi…');
  let status = 0;
  try {
    status = await rolfSaveRow('contact_messages', {
      first_name: first.value.trim(), last_name: last.value.trim(), email: email.value.trim(),
      subject: subject ? subject.options[subject.selectedIndex].text : '', message: message.value.trim(),
      lang: LANG, page: location.pathname.split('/').pop(),
    });
  } catch (err) {}
  btn.disabled = false;
  btn.innerHTML = label;
  if (status === 201) {
    form.reset();
    note.className = 'form-result ok';
    note.textContent = tr('contactOk', '✓ Message sent. We reply within 24 business hours.', '✓ Message envoyé. Nous vous répondons sous 24 h ouvrées.');
  } else {
    note.className = 'form-result error';
    note.textContent = tr('contactError', 'Your message could not be sent. Please try again in a moment.', "Votre message n'a pas pu être envoyé. Merci de réessayer dans un instant.");
  }
}

/* ========== PARRAINAGE ========== */
function copyReferralCode(code, btn) {
  navigator.clipboard?.writeText(code).catch(() => {});
  if (btn) {
    const original = btn.textContent;
    btn.textContent = STR.copied;
    setTimeout(() => { btn.textContent = original; }, 2000);
  }
}

/* ========== PRODUCT GALLERY ========== */
function switchProductImg(src, thumb, fallback) {
  const main = document.getElementById('productMainImg');
  if (main) {
    main.src = src;
    main.classList.toggle('is-pack', rolfIsPackshot(src));
    main.closest('.product-gallery-main')?.classList.remove('zoomed');
    main.onerror = fallback ? () => { main.onerror = null; main.src = fallback; } : null;
  }
  document.querySelectorAll('.product-thumb').forEach(t => t.classList.remove('active'));
  thumb?.classList.add('active');
}

/* ========== CATALOG (DATA-DRIVEN, PAGINATED) ========== */
let CATALOG = [];
let catalogFiltered = [];
let catalogPage = 1;
const CATALOG_PAGE_SIZE = 30;
let catalogLoadPromise = null;

// "out" products stay reachable by direct link (product page) but are hidden everywhere else.
// Address of a product page: its own page (built by scripts/build_product_pages.py) when it
// is on sale, else the generic product.html?ref=… (always works).
function rolfProductHref(p) {
  const ref = typeof p === 'string' ? p : p.ref;
  const q = typeof p === 'string' ? CATALOG.find(x => x.ref === ref) : p;
  const slug = q && (LANG === 'fr' ? q.slug : q['slug_' + LANG]);
  // fr / en: a page for every product on sale; other languages only once its description is translated
  const hasPage = q && (LANG === 'fr' || LANG === 'en' || q['desc_' + LANG]);
  return slug && hasPage && rolfIsListed(q) ? slug + '.html' : 'product.html?ref=' + encodeURIComponent(ref);
}

// Brands on pause (data/catalog_pause.json, written by the build from the pause settings)
let ROLF_PAUSED = new Set();
let ROLF_PAUSED_PAGES = new Set();
// While a brand is on pause, links to its pages (and to categories that only exist with it) are
// hidden: a card or list item disappears, a link inside a sentence becomes plain text.
function rolfHidePausedLinks(root) {
  if (!ROLF_PAUSED.size) return;
  const brands = [...ROLF_PAUSED];
  (root || document).querySelectorAll('a[href]').forEach(a => {
    let u;
    try { u = new URL(a.getAttribute('href'), location.href); } catch (e) { return; }
    if (u.origin !== location.origin || !/\.html$/.test(u.pathname)) return;
    const rel = u.pathname.replace(/^\/+/, '');
    const file = rel.split('/').pop();
    if (!ROLF_PAUSED_PAGES.has(rel) && !brands.some(b => file.includes(b))) return;
    const box = a.closest('.feature, .cat-card, .guide-card, .product-card, .tier-card, li');
    if (box && !box.closest('p')) { box.style.display = 'none'; return; }
    const span = document.createElement('span');
    span.textContent = a.textContent;
    a.replaceWith(span);
  });
  // A block of category tiles left with a single tile (e.g. « Or by category »: only Watches) looks
  // broken: hide the block and its title while the pause lasts
  document.querySelectorAll('.type-photos-grid').forEach(grid => {
    const left = [...grid.querySelectorAll('a.feature')].filter(a => a.style.display !== 'none');
    if (left.length > 1) return;
    grid.style.display = 'none';
    const title = grid.previousElementSibling;
    if (title && title.classList.contains('type-sublabel')) title.style.display = 'none';
  });
  const tab = document.querySelector('.tab-btn[data-filter="bijoux"]');
  if (tab && ![...document.querySelectorAll('.product-card[data-cat]')].some(c => c.dataset.cat.split(' ').includes('bijoux'))) tab.style.display = 'none';
}
function rolfIsListed(p) {
  // retired = no longer in the « pricelist trendy » Sheet (scripts/sync_sheet.py)
  // no photo = not on ROLF
  return !p.retired && !!p.img && (p.availability || 'in') !== 'out' && !ROLF_PAUSED.has(p.brand_slug);
}

function rolfFillHomeSelection() {
  const grid = document.getElementById('bestsellersGrid');
  if (!grid) return;
  const listed = new Set(CATALOG.map(p => p.ref));
  const cards = [...grid.querySelectorAll('.product-card')];
  const wanted = cards.length;
  const shown = new Set();
  const byRef = new Map(CATALOG.map(p => [p.ref, p]));
  cards.forEach(card => {
    const m = (card.querySelector('a[href*="ref="]')?.getAttribute('href') || '').match(/ref=([^&"]+)/);
    const ref = card.dataset.ref || (m ? decodeURIComponent(m[1]) : null);
    if (ref && listed.has(ref)) {
      shown.add(ref);
      // Photos redrawn as in the catalogue: every photo, swipeable (the HTML card only has one).
      // Only the photo block is swapped, so the rest of the card (buttons, links) stays in place.
      const tmp = document.createElement('div');
      tmp.innerHTML = renderProductCard(byRef.get(ref)).trim();
      const freshImgs = tmp.querySelector('.product-img-wrap'), oldImgs = card.querySelector('.product-img-wrap');
      if (freshImgs && oldImgs && freshImgs.querySelectorAll('.card-track img').length > 1) oldImgs.replaceWith(freshImgs);
    } else card.remove();
  });
  const done = () => { renderIcons(grid); rolfObserveTracks(grid); };
  if (shown.size >= wanted) { done(); return; }
  const usedBrands = new Set(CATALOG.filter(p => shown.has(p.ref)).map(p => p.brand_slug));
  const pool = CATALOG.filter(p => !shown.has(p.ref) && (p.availability || 'in') === 'in' && p.img);
  const pick = [];
  for (const p of pool) {
    if (shown.size + pick.length >= wanted) break;
    if (usedBrands.has(p.brand_slug)) continue;
    usedBrands.add(p.brand_slug); pick.push(p);
  }
  for (const p of pool) {
    if (shown.size + pick.length >= wanted) break;
    if (!pick.includes(p)) pick.push(p);
  }
  grid.insertAdjacentHTML('beforeend', pick.map(p => renderProductCard(p).replace('<div class="product-card"',
    `<div class="product-card" data-cat="${p.type !== 'montres' ? 'bijoux' : p.public === 'mixte' ? 'homme femme' : p.public === 'femme' ? 'femme' : 'homme'}"`)).join(''));
  done();
}

/* Case size of a watch (filter « Taille du boîtier »): the first number of specs.diameter, in mm */
const CASE_SIZES = ['xs', 's', 'm', 'l'];
function rolfCaseSize(p) {
  if (p.type !== 'montres') return undefined;
  const m = String((p.specs && p.specs.diameter) || '').match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return undefined;
  const v = parseFloat(m[1].replace(',', '.'));
  return v < 34 ? 'xs' : v < 40 ? 's' : v < 44 ? 'm' : 'l';
}
function rolfCaseSizeLabel(k) {
  return {
    xs: tr('caseXs', 'Small (under 34 mm)', 'Petite (moins de 34 mm)'),
    s: tr('caseS', 'Medium (34 to 39 mm)', 'Moyenne (34 à 39 mm)'),
    m: tr('caseM', 'Large (40 to 43 mm)', 'Grande (40 à 43 mm)'),
    l: tr('caseL', 'Extra large (44 mm and more)', 'Très grande (44 mm et plus)'),
  }[k] || k;
}
// The « Case size » section is added by the script to every catalogue page, before « Material »
function buildCaseSizeGroup() {
  let box = document.getElementById('filterCaseSize');
  if (!box) {
    const before = document.getElementById('filterMaterial')?.closest('.filter-group');
    if (!before) return;
    const g = document.createElement('div');
    g.className = 'filter-group filter-case-size';
    g.innerHTML = `<h3>${escapeHtml(tr('caseTitle', 'Case size', 'Taille du boîtier'))}</h3><div class="filter-options" id="filterCaseSize"></div>`;
    before.parentNode.insertBefore(g, before);
    box = g.querySelector('#filterCaseSize');
  }
  const counts = new Map();
  CATALOG.forEach(p => { if (p.case_size) counts.set(p.case_size, (counts.get(p.case_size) || 0) + 1); });
  box.innerHTML = CASE_SIZES.filter(k => counts.has(k)).map(k =>
    `<label class="filter-option"><input type="checkbox" data-group="case_size" value="${k}" /> ${escapeHtml(rolfCaseSizeLabel(k))} <span class="filter-count">${counts.get(k)}</span></label>`).join('');
}

/* More filters (inspired by the big watch & jewellery shops), computed from the product texts.
   A product only gets a value when its sheet says so (never guessed); a section only shows
   when it has products on the page. Values can be several (a ring with topaz and pearl). */
const rolfTxt = p => rolfNorm([p.name, p.desc, p.specs ? Object.values(p.specs).join(' ') : ''].join(' '));
const EXTRA_FILTERS = [
  { group: 'movement', kind: 'w', title: ['Movement', 'Mouvement'], opts: [
    ['auto', 'Automatic', 'Automatique', t => /automati/.test(t)],
    ['quartz', 'Quartz', 'Quartz', t => /quartz|ronda/.test(t) && !/meca ?quartz/.test(t)],
    ['mecaquartz', 'Meca-quartz', 'Méca-quartz', t => /meca ?quartz/.test(t)],
    ['smart', 'Smartwatch', 'Connectée', (t, p) => p.brand_slug === 'smarty' || /connecte|smartwatch/.test(t)],
  ] },
  { group: 'function', kind: 'w', title: ['Functions', 'Fonctions'], opts: [
    ['chrono', 'Chronograph', 'Chronographe', t => /chrono/.test(t)],
    ['skeleton', 'Skeleton', 'Squelette', t => /squelet|skeleton/.test(t)],
    ['gmt', 'GMT', 'GMT', t => /\bgmt\b/.test(t)],
    ['date', 'Date', 'Date', t => /\bdate\b|dateur/.test(t)],
    ['moon', 'Moon phase', 'Phase de lune', t => /phase de lune|moon ?phase/.test(t)],
  ] },
  { group: 'origin', kind: 'w', title: ['Movement origin', 'Origine du mouvement'], opts: [
    ['swiss', 'Swiss', 'Suisse', t => /suisse|swiss|ronda|\beta\b|sellita/.test(t)],
    ['japan', 'Japanese', 'Japonais', t => /japon|japan|miyota|seiko|citizen/.test(t)],
  ] },
  { group: 'shape', kind: 'w', title: ['Case shape', 'Forme du boîtier'], opts: [
    ['round', 'Round', 'Rond', t => /boitier rond|round case/.test(t)],
    ['rect', 'Rectangular', 'Rectangulaire', t => /rectang/.test(t)],
    ['square', 'Square', 'Carré', t => /boitier carre|square case/.test(t)],
    ['tonneau', 'Tonneau', 'Tonneau', t => /tonneau/.test(t)],
    ['octa', 'Octagonal', 'Octogonal', t => /octogon|octagon/.test(t)],
    ['oval', 'Oval', 'Ovale', t => /oval/.test(t)],
  ] },
  { group: 'strap', kind: 'w', title: ['Strap', 'Bracelet'], opts: [
    ['steel', 'Steel', 'Acier', t => /bracelet[^,]{0,40}acier|steel (strap|bracelet)/.test(t)],
    ['leather', 'Leather', 'Cuir', t => /cuir|leather/.test(t)],
    ['mesh', 'Milanese mesh', 'Milanais', t => /milanais|mesh/.test(t)],
    ['silicone', 'Silicone', 'Silicone', t => /silicone/.test(t)],
  ] },
  { group: 'water', kind: 'w', title: ['Water resistance', 'Étanchéité'], opts: [
    ['3', '3 ATM (30 m)', '3 ATM (30 m)', (t, p) => rolfAtm(p) === 3],
    ['5', '5 ATM (50 m)', '5 ATM (50 m)', (t, p) => rolfAtm(p) === 5],
    ['10', '10 ATM and more (100 m+)', '10 ATM et plus (100 m+)', (t, p) => rolfAtm(p) >= 10],
  ] },
  { group: 'stone', kind: 'j', title: ['Stone', 'Pierre'], opts: [
    ['topaz', 'Topaz', 'Topaze', t => /topaz/.test(t)],
    ['pearl', 'Pearl', 'Perle', t => /perle|pearl/.test(t)],
    ['sapphire', 'Sapphire', 'Saphir', t => /saphir|sapphire/.test(t)],
    ['spinel', 'Spinel', 'Spinelle', t => /spinel/.test(t)],
    ['tourmaline', 'Tourmaline', 'Tourmaline', t => /tourmalin/.test(t)],
    ['ruby', 'Ruby', 'Rubis', t => /rubis|ruby/.test(t)],
    ['emerald', 'Emerald', 'Émeraude', t => /emeraude|emerald/.test(t)],
    ['onyx', 'Onyx', 'Onyx', t => /onyx/.test(t)],
    ['amazonite', 'Amazonite', 'Amazonite', t => /amazonit/.test(t)],
    ['amethyst', 'Amethyst', 'Améthyste', t => /amethy/.test(t)],
    ['mother', 'Mother-of-pearl', 'Nacre', t => /nacre|mother of pearl/.test(t)],
  ] },
  { group: 'metalcolor', kind: 'j', title: ['Metal colour', 'Couleur du métal'], opts: [
    ['gold', 'Gold-coloured', 'Doré', (t, p) => (p.specs && p.specs.metal_color === 'Doré') || p.brand_slug === 'jackie-gold' && !/or blanc|white gold/.test(t)],
    ['silver', 'Silver-coloured', 'Argenté', (t, p) => (p.specs && p.specs.metal_color === 'Rhodié') || /or blanc|white gold/.test(t)],
  ] },
  { group: 'motif', kind: 'j', title: ['Motif', 'Motif'], opts: [
    ['star', 'Star', 'Étoile', t => /etoile|\bstar/.test(t)],
    ['flower', 'Flower', 'Fleur', t => /fleur|flower/.test(t)],
    ['heart', 'Heart', 'Cœur', t => /coeur|heart/.test(t)],
  ] },
];
function rolfAtm(p) {
  const w = String((p.specs && p.specs.water_resistance) || '');
  const atm = w.match(/(\d+)\s*atm/i), m = w.match(/(\d+)\s*m\b/i);
  return atm ? +atm[1] : m ? Math.round(+m[1] / 10) : 0;
}
function rolfExtraValues(p) {
  const t = rolfTxt(p), isW = p.type === 'montres';
  EXTRA_FILTERS.forEach(f => {
    if ((f.kind === 'w') !== isW) return;
    const v = f.opts.filter(o => o[3](t, p)).map(o => o[0]);
    if (v.length) p[f.group] = v;
  });
}
function buildExtraFilterGroups() {
  const before = document.getElementById('filterMaterial')?.closest('.filter-group');
  if (!before) return;
  EXTRA_FILTERS.forEach(f => {
    const id = 'filterX_' + f.group;
    let box = document.getElementById(id);
    if (!box) {
      const g = document.createElement('div');
      g.className = 'filter-group filter-extra';
      g.innerHTML = `<h3>${escapeHtml(tr('fx_' + f.group, f.title[0], f.title[1]))}</h3><div class="filter-options" id="${id}"></div>`;
      before.parentNode.insertBefore(g, before);
      box = g.querySelector('#' + id);
    }
    const counts = new Map();
    CATALOG.forEach(p => (p[f.group] || []).forEach(v => counts.set(v, (counts.get(v) || 0) + 1)));
    box.innerHTML = f.opts.filter(o => counts.has(o[0])).map(o =>
      `<label class="filter-option"><input type="checkbox" data-group="${f.group}" value="${o[0]}" /> ${escapeHtml(tr('fx_' + f.group + '_' + o[0], o[1], o[2]))} <span class="filter-count">${counts.get(o[0])}</span></label>`).join('');
  });
}

function loadCatalog() {
  if (catalogLoadPromise) return catalogLoadPromise;
  const pause = fetch(SITE_ROOT + 'data/catalog_pause.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
  catalogLoadPromise = fetch(SITE_ROOT + 'data/products.json')
    .then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return Promise.all([res.json(), pause]);
    })
    .then(([data, ps]) => {
      ROLF_PAUSED = new Set((ps && ps.brands) || []);
      ROLF_PAUSED_PAGES = new Set((ps && ps.pages) || []);
      data.forEach((p, i) => { p._idx = i; p.case_size = rolfCaseSize(p); rolfExtraValues(p); });
      CATALOG = data.filter(rolfIsListed);
      rolfFillHomeSelection();
      rolfHidePausedLinks();
      return CATALOG;
    })
    .catch(err => {
      console.error('Impossible de charger le catalogue :', err);
      return [];
    });
  return catalogLoadPromise;
}

const PRODUCT_IMG_BASE = SITE_ROOT + 'images/products/';
// Cards, search and cart use light 520 px WebP thumbnails (scripts/make_thumbs.py);
// the original photo is kept for the product page and the zoom, and used if a thumbnail is missing.
const PRODUCT_THUMB_BASE = SITE_ROOT + 'images/thumbs/';
function rolfThumb(src) {
  return src.startsWith(PRODUCT_IMG_BASE) ? PRODUCT_THUMB_BASE + src.slice(PRODUCT_IMG_BASE.length).replace(/\.(jpe?g|png)$/i, '.webp') : src;
}
// onerror: thumbnail missing → original photo, then the given fallback
const ROLF_THUMB_ERR = "if(this.dataset.full){this.src=this.dataset.full;this.dataset.full='';return}";

// Shown only when a product photo fails to load: a neutral tile, never someone else's product
const PLACEHOLDER_IMAGES = { montres: [SITE_ROOT + 'images/placeholder.svg'], bijoux: [SITE_ROOT + 'images/placeholder.svg'] };

const TYPE_LABELS_PLURAL = BASE_LANG === 'en'
  ? { montres: 'Watches', bagues: 'Rings', bracelets: 'Bracelets', colliers: 'Necklaces', boucles: 'Earrings', ecouteurs: 'Bluetooth earbuds' }
  : { montres: 'Montres', bagues: 'Bagues', bracelets: 'Bracelets', colliers: 'Colliers', boucles: "Boucles d'oreilles", ecouteurs: 'Oreillettes Bluetooth' };
const TYPE_LABELS_SINGULAR = BASE_LANG === 'en'
  ? { montres: 'Watch', bagues: 'Ring', bracelets: 'Bracelet', colliers: 'Necklace', boucles: 'Earrings', ecouteurs: 'Bluetooth earbuds' }
  : { montres: 'Montre', bagues: 'Bague', bracelets: 'Bracelet', colliers: 'Collier', boucles: "Boucles d'oreilles", ecouteurs: 'Oreillettes Bluetooth' };
const PUBLIC_LABELS = BASE_LANG === 'en'
  ? { homme: 'Men', femme: 'Women', mixte: 'Unisex', enfant: 'Kids' }
  : { homme: 'Homme', femme: 'Femme', mixte: 'Mixte', enfant: 'Enfant' };
const MATERIAL_LABELS = BASE_LANG === 'en'
  ? { acier: 'Steel', or: 'Gold', argent: 'Silver', metal: 'Metal', plastique: 'Plastic', cuir: 'Leather', silicone: 'Silicone' }
  : { acier: 'Acier', or: 'Or', argent: 'Argent', metal: 'Métal', plastique: 'Plastique', cuir: 'Cuir', silicone: 'Silicone' };
const COLOR_LABELS = BASE_LANG === 'en'
  ? { or: 'Gold', argent: 'Silver', noir: 'Black', rose: 'Pink', blanc: 'White', bleu: 'Blue', vert: 'Green', rouge: 'Red', multicolore: 'Multicolour' }
  : { or: 'Or', argent: 'Argent', noir: 'Noir', rose: 'Rose', blanc: 'Blanc', bleu: 'Bleu', vert: 'Vert', rouge: 'Rouge', multicolore: 'Multicolore' };
const STYLE_LABELS = BASE_LANG === 'en'
  ? { classique: 'Classic', moderne: 'Modern', vintage: 'Vintage', sportif: 'Sporty', romantique: 'Romantic' }
  : { classique: 'Classique', moderne: 'Moderne', vintage: 'Vintage', sportif: 'Sportif', romantique: 'Romantique' };

for (const [k, v] of Object.entries({ TYPE_LABELS_PLURAL, TYPE_LABELS_SINGULAR, PUBLIC_LABELS, MATERIAL_LABELS, COLOR_LABELS, STYLE_LABELS })) {
  if (I18N[k]) Object.assign(v, I18N[k]);
}

const BRAND_STORIES = {
  'avi-8': BASE_LANG === 'en' ? {
    title: 'The story of AVI-8',
    paragraphs: [
      "AVI-8 was born from a passion for aviation and its history. Rather than creating just another pilot's watch, the British brand sets out to tell the stories of the men and machines that shaped aviation — from iconic aircraft to the aviators who flew them.",
      'Every model borrows cues from the cockpit: dials inspired by flight instruments, leather straps echoing pilot flight suits, and details crafted with care. Timeless watches, built to last, honouring the heroism and ingenuity of aviation.',
      'Aviation heritage, horological precision.',
    ],
  } : {
    title: "L'histoire d'AVI-8",
    paragraphs: [
      "AVI-8 est née d'une passion pour l'aviation et son histoire. Plutôt que de créer une énième montre de pilote, la marque britannique s'attache à raconter les histoires d'hommes et de machines qui ont marqué l'aviation — des avions emblématiques aux aviateurs qui les ont fait voler.",
      "Chaque modèle reprend des codes empruntés au cockpit : cadrans inspirés des instruments de bord, bracelets en cuir évoquant les combinaisons de pilote, finitions pensées dans les moindres détails. Des montres intemporelles, conçues pour durer, qui rendent hommage à l'héroïsme et à l'ingéniosité de l'aviation.",
      "L'Aéronautisme au service de l'Horlogerie.",
    ],
  },
  'earnshaw': BASE_LANG === 'en' ? {
    title: 'The story of Earnshaw',
    paragraphs: [
      'Earnshaw takes its name from Thomas Earnshaw (1749-1829), a pioneer of marine chronometry. He refined the shipboard chronometers used by the Royal Navy — including the one aboard HMS Beagle on the voyage that inspired Charles Darwin’s "On the Origin of Species".',
      'Every Earnshaw watch carries that heritage: each model references an explorer, a place or a ship that shaped the history of navigation. A pioneering spirit behind precise, elegant watchmaking, made for enthusiasts and collectors alike.',
    ],
  } : {
    title: "L'histoire d'Earnshaw",
    paragraphs: [
      "Earnshaw tire son nom de Thomas Earnshaw (1749-1829), pionnier de l'horlogerie marine. C'est lui qui a perfectionné les chronomètres embarqués de la Royal Navy — dont celui du HMS Beagle, le navire qui emmena Charles Darwin dans le voyage à l'origine de « L'Origine des espèces ».",
      "Chaque montre Earnshaw porte cet héritage : les modèles font référence à un explorateur, un lieu ou un navire qui a marqué l'histoire de la navigation. Un esprit pionnier au service d'une horlogerie précise et élégante, pensée pour les passionnés comme pour les connaisseurs.",
    ],
  },
  'nubeo': BASE_LANG === 'en' ? {
    title: 'The story of Nubeo',
    paragraphs: [
      'NUBEO draws its inspiration from two frontiers still largely unexplored: the ocean depths, only 5% of which have been mapped to date, and space, beyond the Kármán line.',
      'Every Nubeo watch channels that fascination into its design: timepieces built for performance and function, where natural and industrial design languages meet.',
      'Between sea & space.',
    ],
  } : {
    title: "L'histoire de Nubeo",
    paragraphs: [
      "NUBEO puise son inspiration entre deux frontières encore largement inexplorées : les profondeurs océaniques, dont seulement 5% ont été cartographiées à ce jour, et l'espace, au-delà de la ligne de Kármán.",
      "Chaque montre Nubeo traduit cette fascination dans son design : des garde-temps pensés pour la performance et la fonctionnalité, à la croisée du naturel et de l'industriel.",
      "Entre mer et espace.",
    ],
  },
  'lee-cooper': BASE_LANG === 'en' ? {
    title: 'The story of Lee Cooper',
    paragraphs: [
      "Lee Cooper was born in 1908 in London's East End, where Morris Cooper founded Europe's first authentic denim brand. In the 1950s, the brand became the first to link music and fashion, dressing artists like the Rolling Stones and Serge Gainsbourg.",
      "Over a century later, Lee Cooper stays true to that spirit — rock'n'roll, authentic, British — now carried through into its watches too.",
    ],
  } : {
    title: "L'histoire de Lee Cooper",
    paragraphs: [
      "Lee Cooper est né en 1908 dans l'East End de Londres, où Morris Cooper fonde la première marque de denim authentique d'Europe. Dans les années 1950, la marque devient la première à relier musique et mode, habillant des artistes comme les Rolling Stones ou Serge Gainsbourg.",
      "Plus d'un siècle plus tard, Lee Cooper reste fidèle à cet esprit — rock'n'roll, authentique, britannique — et le porte désormais jusque dans ses montres.",
    ],
  },
  'trendy-kiss': BASE_LANG === 'en' ? {
    title: 'The story of Trendy Kiss',
    paragraphs: [
      "Founded in 2006 in Besançon, France's historic watchmaking capital, TrendyKiss creates on-trend and classic watches for women looking for an accessory that feels like their own.",
      'Two new collections a year and over 150 references: a constantly refreshed range at accessible prices. Today, TrendyKiss is sold in more than 1,000 points of sale in France and internationally.',
    ],
  } : {
    title: "L'histoire de Trendy Kiss",
    paragraphs: [
      "Créée en 2006 à Besançon, capitale française de l'horlogerie, TrendyKiss propose des montres tendances et classiques pensées pour les femmes en quête d'un accessoire qui leur ressemble.",
      "Deux nouvelles collections par an, plus de 150 références : une offre renouvelée en permanence, à des prix accessibles. Aujourd'hui, TrendyKiss est distribuée dans plus de 1000 points de vente en France et à l'international.",
    ],
  },
  'jdm-military': BASE_LANG === 'en' ? {
    title: 'The story of JDM Military',
    paragraphs: [
      'JDM Military brings Swiss precision to the outdoor spirit. Rugged cases, legible dials, water resistance up to 100m depending on the model: every watch is built to keep up, from the office to the mountains.',
      '100% Swiss Made, 5-year warranty — reliability built to last.',
    ],
  } : {
    title: "L'histoire de JDM Military",
    paragraphs: [
      "JDM Military incarne la précision suisse appliquée à l'esprit outdoor. Boîtiers robustes, cadrans lisibles, étanchéité jusqu'à 100m selon les modèles : chaque montre est conçue pour suivre l'action, du bureau à la montagne.",
      "100% Swiss Made, garantie 5 ans — une exigence de fiabilité pensée pour durer.",
    ],
  },
  'jacques-du-manoir': BASE_LANG === 'en' ? {
    title: 'The story of Jacques du Manoir',
    paragraphs: [
      'Jacques du Manoir is a Swiss Made house devoted to timeless, elegant watchmaking for women, inspired by the French Riviera lifestyle — from the clean rectangular lines of the Emily to the refined, diamond-set codes of the Inspiration collection.',
      'Based in Wallbach, Switzerland, the house pairs classic design with quality materials: stainless steel cases, sapphire-ready crystals and mother-of-pearl dials, for pieces made to be worn and passed down.',
    ],
  } : {
    title: "L'histoire de Jacques du Manoir",
    paragraphs: [
      "Jacques du Manoir est une maison horlogère Swiss Made dédiée à une élégance intemporelle pour la femme, inspirée de l'art de vivre de la Riviera française — des lignes épurées et rectangulaires de la Emily aux codes raffinés, sertis de diamants, de la collection Inspiration.",
      "Basée à Wallbach, en Suisse, la maison allie design classique et matériaux nobles : boîtiers en acier inoxydable, verres saphir et cadrans nacre, pour des pièces faites pour durer et se transmettre.",
    ],
  },
  'spinnaker': BASE_LANG === 'en' ? {
    title: 'The story of Spinnaker',
    paragraphs: [
      "It was the moment Man first set out to cross the seas that a heritage of courage, skill and ingenuity was born. Sailing is navigation in its purest form — and it is this world of seafaring that Spinnaker watches pay tribute to, through a blend of design, craftsmanship and noble materials.",
      'The Spinnaker spirit is enterprising, adventurous, bold and dynamic — a style built to be admired just as well on land as at sea.',
    ],
  } : {
    title: "L'histoire de Spinnaker",
    paragraphs: [
      "C'est à partir du moment où l'Homme a voulu traverser les mers qu'un héritage de courage, de compétences et d'ingéniosité s'est formé. La navigation à voile est la forme la plus pure de la navigation — et c'est à ce monde du nautisme que les montres Spinnaker rendent hommage, à travers une combinaison de design, d'artisanat et de matériaux nobles.",
      "L'Homme Spinnaker est entreprenant, aventurier, audacieux et dynamique — un style qui rend chaque pièce admirable tant sur terre qu'en mer.",
    ],
  },
  'jackie-gold': BASE_LANG === 'en' ? {
    title: 'The story of Jackie Gold',
    paragraphs: [
      'My jewelry is inspired by stories from all over the world. Inspiration can be found in the smallest details: a color, a line, an atmosphere — like the Savanna necklace, inspired by the colorful sunsets of South Africa, or the Canal ring, whose graceful lines echo Amsterdam’s iconic canal belt. I find inspiration everywhere.',
      'Every piece is designed with meticulous attention to detail, in 14K gold — made to be layered, mixed and worn every day.',
    ],
  } : {
    title: "L'histoire de Jackie Gold",
    paragraphs: [
      "Mes bijoux naissent d'histoires venues du monde entier. L'inspiration se cache dans les petits détails : une couleur, une ligne, une atmosphère. Comme le collier Savanna, inspiré des couchers de soleil colorés d'Afrique du Sud, ou la bague Canal, dont les lignes gracieuses rappellent celles de la ceinture de canaux d'Amsterdam. Je trouve l'inspiration partout.",
      "Chaque bijou est conçu avec le plus grand soin, en or 14K — pensé pour être superposé, mixé et porté au quotidien.",
    ],
  },
};
if (I18N.BRAND_STORIES) Object.assign(BRAND_STORIES, I18N.BRAND_STORIES);

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// safe to embed inside a single-quoted JS string literal that itself sits inside a double-quoted HTML attribute
function jsAttrString(str) {
  const jsEscaped = String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return jsEscaped.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatPriceEUR(n) {
  const rounded = Math.round(n * 100) / 100;
  if (Number.isInteger(rounded)) return `${rounded} €`;
  const s = rounded.toFixed(2).replace('.', ',');
  return `${s} €`;
}

function productImage(p) {
  const set = p.type === 'montres' ? PLACEHOLDER_IMAGES.montres : PLACEHOLDER_IMAGES.bijoux;
  const idx = typeof p._idx === 'number' ? p._idx : 0;
  return set[idx % set.length];
}

function productImageSrc(p) {
  return p.img ? PRODUCT_IMG_BASE + encodeURIComponent(p.img) : productImage(p);
}

function localizedName(p) {
  return (LANG !== 'fr' && p['name_' + LANG]) || (BASE_LANG === 'en' && p.name_en) || p.name;
}

function localizedDesc(p) {
  return (LANG !== 'fr' && p['desc_' + LANG]) || (BASE_LANG === 'en' && p.desc_en) || p.desc || '';
}

function rolfIsPackshot(src) {
  return /(^|\/)images\/(products|thumbs)\//.test(src) && !/_[1-9]\.(jpe?g|webp)$/i.test(decodeURIComponent(src));
}

// Photo order: in lists (mode 'card') the plain packshot comes first so every product
// is shown whole; on the product page too (the customer finds the photo he clicked),
// then the lifestyle photos.
// p.images, when set, only fixes the order of the lifestyle photos.
function productImages(p, mode) {
  const files = Array.isArray(p.images) && p.images.length ? p.images : [...(p.extra_images || []), ...(p.img ? [p.img] : [])];
  const lifestyle = files.filter(f => f !== p.img).map(f => PRODUCT_IMG_BASE + encodeURIComponent(f));
  if (!p.img) return lifestyle.length ? lifestyle : [productImage(p)];
  const pack = PRODUCT_IMG_BASE + encodeURIComponent(p.img);
  return [pack, ...lifestyle];
}

function productImageFallback(p) {
  return p.img && (p.extra_images || []).length ? productImageSrc(p) : productImage(p);
}

function renderProductCard(p) {
  const nameSafe = escapeHtml(localizedName(p));
  const catLine = `${PUBLIC_LABELS[p.public] || p.public} — ${TYPE_LABELS_SINGULAR[p.type] || p.type} — ${escapeHtml(p.brand)}`;
  const priceHtml = p.was
    ? `<span class="price-now">${formatPriceEUR(p.price)}</span><span class="price-was">${formatPriceEUR(p.was)}</span>`
    : `<span class="price-now">${formatPriceEUR(p.price)}</span>`;
  const badgeHtml = p.was
    ? `<span class="product-badge badge-promo">-${Math.round((1 - p.price / p.was) * 100)}%</span>`
    : '';
  const href = rolfProductHref(p);
  const wished = rolfIsWished(p.ref);
  const imgs = productImages(p, 'card');
  const slides = imgs.map((src, i) => {
    const cls = rolfIsPackshot(src) ? ' class="is-pack"' : '';
    const th = rolfThumb(src);
    const full = th !== src ? ` data-full="${src}"` : '';
    return i === 0
      ? `<img${cls} src="${th}"${full} alt="${nameSafe}" loading="lazy" draggable="false" onerror="${ROLF_THUMB_ERR}this.onerror=null;this.src='${productImageFallback(p)}'" />`
      : `<img${cls} data-src="${th}"${full} alt="${nameSafe}" draggable="false" onerror="${ROLF_THUMB_ERR}rolfDropSlide(this)" />`;   // loaded on hover / swipe (rolfLoadSlides)
  }).join('');
  const sliderUi = imgs.length > 1
    ? `<div class="card-dots">${imgs.map((_, i) => `<span${i === 0 ? ' class="on"' : ''}></span>`).join('')}</div>` +
      `<button type="button" class="card-arrow prev" aria-label="${STR.prevImg}" onclick="rolfCardSlide(this,-1)">‹</button>` +
      `<button type="button" class="card-arrow next" aria-label="${STR.nextImg}" onclick="rolfCardSlide(this,1)">›</button>`
    : '';
  return `
    <div class="product-card" data-type="${p.type}" data-public="${p.public}" data-brand="${p.brand_slug}" data-material="${p.material}" data-color="${p.color}" data-style="${p.style}" data-price="${p.price}">
      <div class="product-img-wrap">
        <a href="${href}" class="card-track">${slides}</a>
        ${badgeHtml}${sliderUi}
      </div>
      <div class="product-quick-actions"><button type="button" class="qa-btn${wished ? ' active' : ''}" data-wish="${escapeHtml(p.ref)}" aria-pressed="${wished}" aria-label="${escapeHtml(tr('wishTitle', 'My wishlist', 'Mes favoris'))}" onclick="event.preventDefault();event.stopPropagation();rolfToggleWish('${p.ref}', this)"><span data-icon="heart"></span></button><a class="qa-btn" href="${href}"><span data-icon="eye"></span></a></div>
      <div class="product-info">
        <div class="product-cat">${catLine}</div>
        <a href="${href}" class="product-name">${nameSafe}</a>
        ${p.rating ? `<div class="card-stars" title="${p.rating[0]} / 5">★ ${String(p.rating[0].toFixed(1)).replace('.', LANG === 'en' ? '.' : ',')} <span>(${p.rating[1]})</span></div>` : ''}
        <div class="product-stars" style="font-size:0.72rem;color:var(--text-muted);letter-spacing:0;font-style:italic">${escapeHtml(localizedDesc(p))}</div>
        <div class="product-footer">
          <div class="product-price">${priceHtml}</div>
          <button class="atc-btn" title="${p.type === 'bagues' ? escapeHtml(tr('atcChoose', 'Choose', 'Choisir')) : escapeHtml(tr('atcAdd', 'Add', 'Ajouter'))}" onclick="${p.type === 'bagues' ? `location.href='${rolfProductHref(p)}'` : `addToCart('${jsAttrString(localizedName(p))}', ${p.price}, this, '${p.img ? jsAttrString(p.img) : ''}', '${jsAttrString(p.ref)}', '', 1, ${p.last_one ? 1 : 0})`}"><span data-icon="cart"></span><span class="atc-label">${p.type === 'bagues' ? escapeHtml(tr('atcChoose', 'Choose', 'Choisir')) : escapeHtml(tr('atcAdd', 'Add', 'Ajouter'))}</span></button>
        </div>
      </div>
    </div>`;
}

function rolfCardSlide(btn, dir) {
  const track = btn.parentElement.querySelector('.card-track');
  if (track) track.scrollBy({ left: dir * track.clientWidth, behavior: 'smooth' });
}

function rolfDropSlide(img) {
  const wrap = img.closest('.product-img-wrap');
  img.remove();
  const dots = wrap && wrap.querySelector('.card-dots');
  if (dots && dots.lastElementChild) dots.lastElementChild.remove();
  if (wrap && wrap.querySelectorAll('.card-track img').length < 2) wrap.querySelectorAll('.card-dots, .card-arrow').forEach(el => el.remove());
}

document.addEventListener('scroll', e => {
  const track = e.target;
  if (!track.classList || !track.classList.contains('card-track')) return;
  const idx = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  const dots = track.parentElement.querySelectorAll('.card-dots span');
  dots.forEach((d, i) => d.classList.toggle('on', i === idx));
}, true);

// A unisex (« mixte ») product also belongs to the Homme and Femme lists
function rolfPublicMatches(pub, wanted) {
  return pub === wanted || (pub === 'mixte' && (wanted === 'homme' || wanted === 'femme'));
}

function buildFilterGroup(containerId, dataGroup, valueField, labelFn) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const counts = new Map();
  CATALOG.forEach(p => {
    const key = p[valueField];
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  if (valueField === 'public' && counts.has('mixte')) ['homme', 'femme'].forEach(k => counts.has(k) && counts.set(k, counts.get(k) + counts.get('mixte')));
  const keys = Array.from(counts.keys()).sort((a, b) => labelFn(a).localeCompare(labelFn(b), 'fr'));
  container.innerHTML = keys.map(key => (
    `<label class="filter-option"><input type="checkbox" data-group="${dataGroup}" value="${escapeHtml(key)}" /> ${escapeHtml(labelFn(key))} <span class="filter-count">${counts.get(key)}</span></label>`
  )).join('');
}

function buildBrandFilterGroup(activeChecked) {
  const container = document.getElementById('filterBrand');
  if (!container) return;
  const { brand: checkedBrands, ...otherChecked } = activeChecked || {};
  const counts = new Map();
  const names = new Map();
  CATALOG.forEach(p => {
    if (!matchesFilters(p, otherChecked)) return;
    counts.set(p.brand_slug, (counts.get(p.brand_slug) || 0) + 1);
    names.set(p.brand_slug, p.brand);
  });
  const previouslyChecked = new Set(checkedBrands || []);
  const keys = Array.from(counts.keys()).sort((a, b) => names.get(a).localeCompare(names.get(b), 'fr'));
  container.innerHTML = keys.map(key => (
    `<label class="filter-option"><input type="checkbox" data-group="brand" value="${escapeHtml(key)}"${previouslyChecked.has(key) ? ' checked' : ''} /> ${escapeHtml(names.get(key))} <span class="filter-count">${counts.get(key)}</span></label>`
  )).join('');
}

function buildFilterOptions() {
  buildFilterGroup('filterType', 'type', 'type', k => TYPE_LABELS_PLURAL[k] || k);
  buildFilterGroup('filterPublic', 'public', 'public', k => PUBLIC_LABELS[k] || k);
  buildBrandFilterGroup(getActiveFilters());
  buildFilterGroup('filterMaterial', 'material', 'material', k => MATERIAL_LABELS[k] || k);
  buildFilterGroup('filterColor', 'color', 'color', k => COLOR_LABELS[k] || k);
  buildFilterGroup('filterStyle', 'style', 'style', k => STYLE_LABELS[k] || k);
  buildCaseSizeGroup();
  buildExtraFilterGroups();
}

// Active filters shown as removable chips above the products (e.g. « Mixte ✕ »)
function rolfRenderActiveChips() {
  const box = document.getElementById('activeFilters');
  if (!box) return;
  const boxes = [...document.querySelectorAll('.filters-sidebar input[type=checkbox][data-group]:checked')];
  if (!boxes.length) { box.innerHTML = ''; return; }
  box.innerHTML = boxes.map((cb, i) => {
    const label = cb.closest('label')?.childNodes;
    const text = label ? [...label].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() : cb.value;
    return `<button type="button" class="filter-chip" data-i="${i}">${escapeHtml(text)} <span aria-hidden="true">✕</span></button>`;
  }).join('') + (boxes.length > 1 ? `<button type="button" class="filter-chip clear">${tr('clearAll', 'Clear all', 'Tout effacer')}</button>` : '');
  box.querySelectorAll('.filter-chip').forEach(btn => btn.onclick = () => {
    if (btn.classList.contains('clear')) boxes.forEach(cb => { cb.checked = false; });
    else boxes[+btn.dataset.i].checked = false;
    catalogPage = 1;
    applyCatalogFilters();
  });
}

function getActiveFilters() {
  const checked = {};
  document.querySelectorAll('.filters-sidebar input[type=checkbox][data-group]:checked').forEach(cb => {
    if (!checked[cb.dataset.group]) checked[cb.dataset.group] = [];
    checked[cb.dataset.group].push(cb.value);
  });
  return checked;
}

function matchesFilters(p, checked) {
  for (const group in checked) {
    const values = checked[group];
    if (!values.length) continue;
    const field = group === 'brand' ? 'brand_slug' : group;
    if (group === 'public') { if (!values.some(v => rolfPublicMatches(p.public, v))) return false; continue; }
    if (Array.isArray(p[field])) { if (!values.some(v => p[field].includes(v))) return false; continue; }
    if (!values.includes(String(p[field]))) return false;
  }
  return true;
}

// Counts next to each filter follow the other active filters (« Femme 70 » on the Lee Cooper
// page, not 846 for the whole shop). Options that would give 0 products are hidden unless ticked.
function rolfUpdateFilterCounts(checked, priceMin, priceMax) {
  const base = CATALOG.filter(p => p.price >= priceMin && p.price <= priceMax && (!rolfPresetRefs || rolfPresetRefs.has(p.ref)));
  document.querySelectorAll('.filters-sidebar .filter-options').forEach(box => {
    box.querySelectorAll('label.filter-option').forEach(label => {
      const cb = label.querySelector('input[data-group]');
      if (!cb) return;
      const group = cb.dataset.group;
      const others = Object.assign({}, checked); delete others[group];
      const field = group === 'brand' ? 'brand_slug' : group;
      const n = base.filter(p => matchesFilters(p, others) &&
        (group === 'public' ? rolfPublicMatches(p.public, cb.value)
          : Array.isArray(p[field]) ? p[field].includes(cb.value) : String(p[field]) === cb.value)).length;
      const span = label.querySelector('.filter-count');
      if (span) span.textContent = n;
      label.classList.toggle('is-empty', n === 0);
      label.style.display = n === 0 && !cb.checked ? 'none' : '';
    });
  });
  // sections added by the script (case size, movement, stone…) disappear when nothing on the page matches
  document.querySelectorAll('#filterCaseSize, .filter-extra .filter-options').forEach(cs => {
    cs.closest('.filter-group').style.display = [...cs.querySelectorAll('label.filter-option')].some(l => l.style.display !== 'none') ? '' : 'none';
  });
  // a section shows how many of its options are ticked, even when folded
  document.querySelectorAll('.filters-sidebar .filter-group').forEach(g => {
    const h = g.querySelector('h3.filter-acc');
    if (!h) return;
    const n = g.querySelectorAll('input[data-group]:checked').length;
    let badge = h.querySelector('.filter-acc-n');
    if (n && !badge) { badge = document.createElement('span'); badge.className = 'filter-acc-n'; h.appendChild(badge); }
    if (badge) { if (n) badge.textContent = n; else badge.remove(); }
  });
}

// Accordion: only « Rechercher », « Marque » and the sections with a ticked option are open at first
// The filters column always fits in the visible part of the screen (computer): at the top of the
// page it starts below the title, so it must be shorter, otherwise its last filters are below the
// screen and can't be reached. At its end the wheel stops there (overscroll-behavior: contain):
// the page scrolls only when the pointer is outside the filters.
function rolfFitFilters() {
  const s = document.querySelector('.collection-layout .filters-sidebar');
  if (!s || !window.matchMedia('(min-width: 901px)').matches) { if (s) s.style.maxHeight = ''; return; }
  const stick = parseFloat(getComputedStyle(s).top) || 100;
  const top = Math.max(s.getBoundingClientRect().top, stick);
  s.style.maxHeight = Math.max(120, window.innerHeight - top - 16) + 'px';
}
(function () {
  let raf = 0;
  const go = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; rolfFitFilters(); }); };
  window.addEventListener('scroll', go, { passive: true });
  window.addEventListener('resize', go);
  document.addEventListener('DOMContentLoaded', go);
  window.addEventListener('load', go);
})();

function rolfFilterAccordion() {
  document.querySelectorAll('.filters-sidebar .filter-group').forEach((g, i) => {
    const h = g.querySelector('h3');
    if (!h || h.classList.contains('filter-acc')) return;
    const isSearch = !!g.querySelector('#collectionSearch');
    if (isSearch) return;
    const isBrand = !!g.querySelector('#filterBrand');
    h.classList.add('filter-acc');
    h.setAttribute('role', 'button'); h.setAttribute('tabindex', '0');
    const open = isBrand || g.querySelector('input:checked') || (g.querySelector('#priceMin') && (document.getElementById('priceMin').value > 0 || document.getElementById('priceMax').value));
    g.classList.toggle('collapsed', !open);
    h.setAttribute('aria-expanded', String(!!open));
    const toggle = () => { const c = g.classList.toggle('collapsed'); h.setAttribute('aria-expanded', String(!c)); };
    h.addEventListener('click', () => { toggle(); rolfFoldBtnState(); });
    h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); rolfFoldBtnState(); } });
  });
  // « Tout fermer »: closes every open filter section (the ticked boxes stay ticked)
  const hdr = document.querySelector('.filters-sidebar .filters-sidebar-hdr');
  if (hdr && !hdr.querySelector('.filters-fold')) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'filters-fold';
    b.textContent = tr('foldAll', 'Close all', 'Tout fermer');
    b.addEventListener('click', () => {
      document.querySelectorAll('.filters-sidebar .filter-group .filter-acc').forEach(h => {
        h.closest('.filter-group').classList.add('collapsed'); h.setAttribute('aria-expanded', 'false');
      });
      rolfFoldBtnState();
      const s = document.querySelector('.filters-sidebar'); if (s) s.scrollTop = 0;
    });
    const reset = hdr.querySelector('button');
    hdr.insertBefore(b, reset ? reset.nextSibling : null);
  }
  rolfFoldBtnState();
}

function rolfFoldBtnState() {
  const b = document.querySelector('.filters-sidebar .filters-fold');
  if (b) b.hidden = !document.querySelector('.filters-sidebar .filter-group:not(.collapsed) .filter-acc');
}

function applyCatalogFilters(opts) {
  if (!CATALOG.length) return;
  const keepPage = !!(opts && opts.keepPage === true);
  const checked = getActiveFilters();
  buildBrandFilterGroup(checked);
  const minInput = parseFloat(document.getElementById('priceMin')?.value);
  const maxInput = parseFloat(document.getElementById('priceMax')?.value);
  const priceMin = isNaN(minInput) ? 0 : minInput;
  const priceMax = isNaN(maxInput) ? Infinity : maxInput;
  const query = (document.getElementById('collectionSearch')?.value || '').trim().toLowerCase();
  const sortKey = document.getElementById('sortSelect')?.value;

  let list = CATALOG.filter(p => matchesFilters(p, checked) && p.price >= priceMin && p.price <= priceMax);
  if (rolfPresetRefs) list = list.filter(p => rolfPresetRefs.has(p.ref));
  rolfUpdateFilterCounts(checked, priceMin, priceMax);

  if (query) list = rolfSearchList(list, query);

  // No brand chosen, relevance order: Spinnaker leads any listing that includes watches,
  // Orus's Spiral collection leads jewellery-only listings.
  const types = checked.type || [];
  if ((!sortKey || sortKey === 'relevance') && !query && !(checked.brand || []).length) {
    const lead = (!types.length || types.includes('montres'))
      ? p => p.brand_slug === 'spinnaker'
      : p => /spiral/i.test(`${p.name} ${p.name_en || ''}`);
    list = list.filter(lead).concat(list.filter(p => !lead(p)));
  }

  if (sortKey === 'price-asc') list = list.slice().sort((a, b) => a.price - b.price);
  else if (sortKey === 'price-desc') list = list.slice().sort((a, b) => b.price - a.price);

  catalogFiltered = list;
  if (!keepPage) catalogPage = 1;
  renderCatalogPage();
  renderBrandStory(checked.brand);
  rolfRenderActiveChips();
  syncCatalogURL(checked);
}

const URL_FILTER_GROUPS = ['brand', 'public', 'type', 'case_size', 'movement', 'function', 'origin', 'shape', 'strap', 'water', 'stone', 'metalcolor', 'motif', 'material', 'color', 'style'];
let rolfPresetState = null;   // filters of a category page, as first shown
let rolfPresetRefs = null;    // exact products of a category page the filters cannot express (automatic watches…)

function rolfCatalogState() {
  const checked = getActiveFilters();
  return JSON.stringify([URL_FILTER_GROUPS.map(g => (checked[g] || []).slice().sort()),
    document.getElementById('priceMin')?.value || '', document.getElementById('priceMax')?.value || '',
    (document.getElementById('collectionSearch')?.value || '').trim()]);
}

// A catalogue address with filters (?brand=…, ?page=2, ?q=…) must never be indexed: the
// canonical already points to the clean category page; this adds « noindex, follow » too.
(function rolfNoindexFiltered() {
  if (!location.search || !document.getElementById('productsGrid')) return;
  let m = document.querySelector('meta[name="robots"]');
  if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m); }
  m.content = 'noindex, follow';
})();

function syncCatalogURL(checked) {
  if (!document.getElementById('productsGrid')) return;
  checked = checked || getActiveFilters();
  const params = new URLSearchParams();
  const onPreset = rolfPresetState && rolfCatalogState() === rolfPresetState;
  if (!onPreset) {
    URL_FILTER_GROUPS.forEach(g => { if (checked[g] && checked[g].length) params.set(g, checked[g].join(',')); });
    const min = document.getElementById('priceMin'), max = document.getElementById('priceMax');
    if (min && min.value !== min.defaultValue) params.set('min', min.value);
    const top = CATALOG.length ? Math.ceil(Math.max(...CATALOG.map(p => p.price))) : Infinity;
    if (max && max.value !== max.defaultValue && !(Number(max.value) >= top)) params.set('max', max.value);
    const q = (document.getElementById('collectionSearch')?.value || '').trim();
    if (q) params.set('q', q);
  }
  const sort = document.getElementById('sortSelect')?.value;
  if (sort && sort !== 'relevance') params.set('sort', sort);
  if (catalogPage > 1) params.set('page', catalogPage);
  const qs = params.toString().replace(/%2C/g, ',');
  try { history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (e) {}
}

const BRAND_STORY_IMAGES = {
  'avi-8': 'avi-8.jpg',
  'earnshaw': 'earnshaw.jpg',
  'nubeo': 'nubeo.jpg',
  'lee-cooper': 'lee-cooper.jpg',
  'trendy-kiss': 'trendy-kiss.jpg',
  'jdm-military': 'jdm-military.jpg',
  'jacques-du-manoir': 'jacques-du-manoir.jpg',
  'spinnaker': 'spinnaker.jpg',
  'jackie-gold': 'jackie-gold.jpg',
};

function renderBrandStory(activeBrands) {
  const el = document.getElementById('brandStory');
  if (!el) return;
  const brands = activeBrands || getActiveFilters().brand || [];
  const slug = brands.length === 1 ? brands[0] : null;
  const story = slug ? BRAND_STORIES[slug] : null;
  if (!story) { el.classList.remove('visible'); el.innerHTML = ''; el.style.backgroundImage = ''; return; }
  const image = BRAND_STORY_IMAGES[slug];
  el.style.backgroundImage = image ? `url('${SITE_ROOT}images/brands/${image}')` : '';
  el.innerHTML = `<h2>${escapeHtml(story.title)}</h2>` + story.paragraphs.map(p => `<p>${escapeHtml(p)}</p>`).join('');
  el.classList.add('visible');
}

function paginationRangeList(current, total) {
  const delta = 1;
  const range = [];
  for (let i = 1; i <= total; i++) {
    if (i === 1 || i === total || (i >= current - delta && i <= current + delta)) {
      range.push(i);
    } else if (range[range.length - 1] !== '...') {
      range.push('...');
    }
  }
  return range;
}

function renderPagination(totalPages) {
  const el = document.getElementById('pagination');
  if (!el) return;
  if (totalPages <= 1) { el.innerHTML = ''; return; }

  let html = `<button class="page-btn page-nav" ${catalogPage === 1 ? 'disabled' : ''} onclick="goToCatalogPage(${catalogPage - 1})">${STR.prev}</button>`;
  paginationRangeList(catalogPage, totalPages).forEach(p => {
    html += p === '...'
      ? `<span class="page-ellipsis">…</span>`
      : `<button class="page-btn ${p === catalogPage ? 'active' : ''}" onclick="goToCatalogPage(${p})">${p}</button>`;
  });
  html += `<button class="page-btn page-nav" ${catalogPage === totalPages ? 'disabled' : ''} onclick="goToCatalogPage(${catalogPage + 1})">${STR.next}</button>`;
  el.innerHTML = html;
}

function renderCatalogPage() {
  const grid = document.getElementById('productsGrid');
  const noResults = document.getElementById('noResults');
  const total = catalogFiltered.length;

  document.querySelectorAll('#resultCount, .js-result-count').forEach(el => { el.textContent = total; });
  if (noResults) noResults.style.display = total === 0 ? 'block' : 'none';
  // Nothing found: suggest the main sections of the menu (same words and links as the header)
  if (noResults && total === 0 && !noResults.querySelector('.no-results-more')) {
    const links = [...document.querySelectorAll('header .nav > a, header .nav > .nav-item > a')]
      .filter(a => !/(^|\/)(index|contact)\.html$/.test(a.getAttribute('href') || '')).slice(0, 4);
    if (links.length) {
      const more = document.createElement('p');
      more.className = 'no-results-more';
      more.innerHTML = escapeHtml(tr('noResultsMore', 'Try another word, or browse:', 'Essayez un autre mot, ou parcourez :')) + ' '
        + links.map(a => `<a href="${escapeHtml(a.getAttribute('href'))}">${escapeHtml(a.textContent.trim())}</a>`).join(' · ');
      noResults.appendChild(more);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));
  if (catalogPage > totalPages) catalogPage = totalPages;
  if (catalogPage < 1) catalogPage = 1;
  const startIdx = (catalogPage - 1) * CATALOG_PAGE_SIZE;
  const pageItems = catalogFiltered.slice(startIdx, startIdx + CATALOG_PAGE_SIZE);

  if (grid) { grid.innerHTML = pageItems.map(renderProductCard).join(''); renderIcons(grid); rolfObserveTracks(grid); }
  renderPagination(totalPages);
}

function goToCatalogPage(n) {
  catalogPage = n;
  renderCatalogPage();
  syncCatalogURL();
  document.querySelector('.collection-header')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function clearCatalogFilters() {
  document.querySelectorAll('.filters-sidebar input[type=checkbox][data-group]').forEach(cb => cb.checked = false);
  const min = document.getElementById('priceMin'), max = document.getElementById('priceMax');
  const maxPrice = CATALOG.length ? Math.ceil(Math.max(...CATALOG.map(p => p.price))) : 1000;
  if (min) min.value = 0;
  if (max) max.value = maxPrice;
  const search = document.getElementById('collectionSearch');
  if (search) search.value = '';
  const sort = document.getElementById('sortSelect');
  if (sort) sort.value = 'relevance';
  rolfPresetRefs = null;   // category page limited to exact products (automatic watches…): whole catalogue again
  applyCatalogFilters();
}

function applyURLParams() {
  const params = new URLSearchParams(location.search);
  const cat = params.get('cat');
  const bijouxTypes = ['bagues', 'bracelets', 'colliers', 'boucles'];

  function check(group, value) {
    const box = Array.from(document.querySelectorAll(`.filters-sidebar input[data-group="${group}"]`)).find(b => b.value === value);
    if (box) box.checked = true;
  }

  URL_FILTER_GROUPS.forEach(g => {
    const v = params.get(g);
    if (v) v.split(',').filter(Boolean).forEach(x => check(g, x));
  });
  // Category page (montres-femme.html…): its filters, unless the address already has some
  const preset = window.ROLF_PRESET;
  const hasUrlFilters = URL_FILTER_GROUPS.some(g => params.get(g)) || cat || params.has('q') || params.has('min') || params.has('max');
  if (preset && !hasUrlFilters) {
    Object.entries(preset.filters || {}).forEach(([g, vs]) => vs.forEach(v => check(g, v)));
    if (preset.min != null && document.getElementById('priceMin')) document.getElementById('priceMin').value = preset.min;
    if (preset.max != null && document.getElementById('priceMax')) document.getElementById('priceMax').value = preset.max;
    rolfPresetState = rolfCatalogState();
    if (preset.refs) rolfPresetRefs = new Set(preset.refs);
  }
  if (cat === 'montres') check('type', 'montres');
  if (cat === 'bijoux') bijouxTypes.forEach(t => check('type', t));
  const q = params.get('q');
  if (q) {
    const search = document.getElementById('collectionSearch');
    if (search) search.value = q;
  }
  const min = params.get('min'), max = params.get('max'), sort = params.get('sort');
  if (min !== null && document.getElementById('priceMin')) document.getElementById('priceMin').value = min;
  if (max !== null && document.getElementById('priceMax')) document.getElementById('priceMax').value = max;
  const sortSel = document.getElementById('sortSelect');
  if (sort && sortSel && Array.from(sortSel.options).some(o => o.value === sort)) sortSel.value = sort;
  const page = parseInt(params.get('page'), 10);
  if (page > 1) catalogPage = page;
}

function wireFilterEvents() {
  document.querySelector('.filters-sidebar')?.addEventListener('change', e => {
    if (e.target.matches('input[type=checkbox][data-group]')) applyCatalogFilters();
  });
  document.getElementById('priceMin')?.addEventListener('input', applyCatalogFilters);
  document.getElementById('priceMax')?.addEventListener('input', applyCatalogFilters);
  document.getElementById('sortSelect')?.addEventListener('change', applyCatalogFilters);
  let searchDebounce;
  document.getElementById('collectionSearch')?.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(applyCatalogFilters, 150);
  });
}

function initCollectionCatalog() {
  const grid = document.getElementById('productsGrid');
  if (!grid) return; // not on collection.html

  loadCatalog().then(() => {
    if (!CATALOG.length) {
      grid.innerHTML = `<p style="padding:40px 0;color:var(--text-muted)">${STR.catalogUnavailable}</p>`;
      return;
    }
    buildFilterOptions();
    applyURLParams();
    wireFilterEvents();
    applyCatalogFilters({ keepPage: true });
    rolfFilterAccordion();
    rolfRestoreCatalogScroll();
  });
}

/* Back from a product page: put the visitor back where they were in the list.
   The position is saved when a product is opened, and restored when the same list
   (same URL) is shown again within 30 minutes. */
function rolfRestoreCatalogScroll() {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('rolf_return') || 'null'); } catch (e) {}
  if (!saved || saved.url !== location.pathname + location.search || Date.now() - saved.t > 30 * 60 * 1000) return;
  try { sessionStorage.removeItem('rolf_return'); } catch (e) {}
  const go = () => window.scrollTo(0, saved.y);
  go(); requestAnimationFrame(go); setTimeout(go, 150); setTimeout(go, 500);
}

if (document.getElementById('productsGrid')) {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  document.getElementById('productsGrid').addEventListener('click', e => {
    if (!e.target.closest('a[href*="product.html"], .product-card a')) return;
    try { sessionStorage.setItem('rolf_return', JSON.stringify({ url: location.pathname + location.search, y: window.scrollY, t: Date.now() })); } catch (err) {}
  });
}

/* Products per row on phones: 1, 2 or 3, remembered per visitor */
function rolfSetCols(n) {
  const grid = document.getElementById('productsGrid');
  if (!grid) return;
  grid.classList.remove('cols-1', 'cols-2', 'cols-3');
  grid.classList.add('cols-' + n);
  document.querySelectorAll('#gridView button').forEach(b => b.classList.toggle('on', b.dataset.cols === String(n)));
  try { localStorage.setItem('rolf_cols', String(n)); } catch (e) {}
  if (typeof rolfSharpen === 'function') rolfSharpen(grid);
}
if (document.getElementById('gridView')) {
  let n = 2;
  try { n = parseInt(localStorage.getItem('rolf_cols'), 10) || 2; } catch (e) {}
  rolfSetCols(n);
}

/* A card's photo carousel goes back to the first photo once the card leaves the screen */
var rolfTrackObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  entries.forEach(en => {
    if (en.isIntersecting || en.target.scrollLeft === 0) return;
    en.target.scrollTo({ left: 0, behavior: 'instant' });
    en.target.parentElement.querySelectorAll('.card-dots span').forEach((d, i) => d.classList.toggle('on', i === 0));
  });
}) : null;
// Only the first photo of each card is loaded with the page; the others when the visitor
// shows interest (mouse over the card, finger on the photos, arrow) — far fewer downloads.
function rolfLoadSlides(track) {
  track.querySelectorAll('img[data-src]').forEach(img => { img.src = img.dataset.src; img.removeAttribute('data-src'); });
}

// Never less sharp than the original: when a card photo is shown wider than the 520 px
// thumbnail (1 product per row on a phone, Retina screens…), the original photo is used.
function rolfSharpen(root) {
  const dpr = window.devicePixelRatio || 1;
  (root || document).querySelectorAll('.card-track img[data-full]').forEach(img => {
    const full = img.dataset.full;
    if (!full || img.getBoundingClientRect().width * dpr <= 520) return;
    if (img.hasAttribute('data-src')) img.dataset.src = full; else if (img.getAttribute('src') !== full) img.src = full;
    img.dataset.full = '';
  });
}
var rolfSharpenTimer;
window.addEventListener('resize', () => { clearTimeout(rolfSharpenTimer); rolfSharpenTimer = setTimeout(() => rolfSharpen(), 300); });

function rolfObserveTracks(root) {
  rolfSharpen(root);
  const tracks = (root || document).querySelectorAll('.card-track');
  tracks.forEach(tr => {
    if (tr.dataset.lazySlides || !tr.querySelector('img[data-src]')) return;
    tr.dataset.lazySlides = '1';
    const load = () => rolfLoadSlides(tr);
    tr.parentElement.addEventListener('pointerenter', load, { once: true });
    tr.addEventListener('touchstart', load, { once: true, passive: true });
    tr.addEventListener('scroll', load, { once: true, passive: true });
  });
  if (rolfTrackObserver) tracks.forEach(tr => rolfTrackObserver.observe(tr));
  // With a mouse: hovering a card shows its second photo (lifestyle), leaving brings the packshot back
  if (window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    tracks.forEach(tr => {
      const wrap = tr.parentElement;
      if (wrap.dataset.hoverSwap || tr.querySelectorAll('img').length < 2) return;
      wrap.dataset.hoverSwap = '1';
      wrap.addEventListener('mouseenter', () => { if (tr.scrollLeft === 0) tr.scrollTo({ left: tr.clientWidth, behavior: 'instant' }); });
      wrap.addEventListener('mouseleave', () => tr.scrollTo({ left: 0, behavior: 'instant' }));
    });
  } else {
    // On a phone: press and hold a card (~half a second) to see its lifestyle photo; release to go back
    tracks.forEach(tr => {
      if (tr.dataset.holdSwap || tr.querySelectorAll('img').length < 2) return;
      tr.dataset.holdSwap = '1';
      let timer = null, held = false, sx = 0, sy = 0;
      tr.addEventListener('touchstart', e => {
        sx = e.touches[0].clientX; sy = e.touches[0].clientY; held = false;
        timer = setTimeout(() => { held = true; tr.scrollTo({ left: tr.clientWidth, behavior: 'instant' }); }, 450);
      }, { passive: true });
      tr.addEventListener('touchmove', e => {
        if (Math.abs(e.touches[0].clientX - sx) > 10 || Math.abs(e.touches[0].clientY - sy) > 10) clearTimeout(timer);
      }, { passive: true });
      tr.addEventListener('touchend', e => {
        clearTimeout(timer);
        if (!held) return;
        e.preventDefault(); // a hold is not a tap: don't open the product
        held = false;
        tr.scrollTo({ left: 0, behavior: 'instant' });
      });
      tr.addEventListener('contextmenu', e => e.preventDefault());
    });
  }
}

/* ========== HEADER SEARCH (live suggestions, exact-ref and full-text) ==========
   Word by word, in any order, without accents or plurals, with the trade words of the 6
   languages (« bague or », « montre femme dorée », « gold ring », « Damenuhr »…) and one typo
   forgiven on long words (« earnshow » → Earnshaw). Used by the header and the catalogue. */
const SEARCH_STOP = new Set(('de des du d la le les l un une en et pour a au aux avec sur ' +
  'the for with and of in on von der die das und fur mit el los las para con y il lo gli di per e ' +
  'voor met het een van').split(' '));
const SEARCH_KW = {
  type: {
    montres: 'montre watch uhr reloj orologio horloge',
    bagues: 'bague ring anillo anello',
    boucles: 'boucle oreille earring ohrring pendiente orecchino oorbel',
    colliers: 'collier necklace kette halskette collar collana ketting',
    bracelets: 'bracelet armband pulsera bracciale',
    ecouteurs: 'ecouteur earbud kopfhorer auricular auricolare oordopje',
  },
  public: {
    femme: 'femme women woman lady dame damen mujer donna dames',
    homme: 'homme men man herren hombre uomo heren',
    enfant: 'enfant kid child junior kinder nino bambino kinderen',
    mixte: 'mixte unisex',
  },
  material: {
    or: 'or gold oro goud', argent: 'argent silver silber plata argento zilver 925',
    acier: 'acier steel stahl acero acciaio staal inox', silicone: 'silicone', plastique: 'plastique plastic',
  },
  color: {
    or: 'dore golden goldfarben dorado dorato goudkleurig', argent: 'argente silvery', noir: 'noir black schwarz negro nero zwart',
    rose: 'rose pink rosa roze', bleu: 'bleu blue blau azul blu blauw', blanc: 'blanc white weiss blanco bianco wit',
    vert: 'vert green grun verde groen', rouge: 'rouge red rot rojo rosso rood',
  },
  brand: { smarty: 'connectee smartwatch connected', 'jackie-gold': 'or gold 14 carat', 'orus-bijoux': 'argent silver 925' },
};
const rolfNorm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const rolfStem = w => (w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : w);
const rolfWords = s => rolfNorm(s).replace(/(\d)mm\b/g, '$1 mm').split(' ').filter(Boolean).map(rolfStem);

function rolfSearchFields(p) {
  if (p._search && p._search.lang === LANG) return p._search;
  const kw = [SEARCH_KW.type[p.type], SEARCH_KW.public[p.public], SEARCH_KW.material[p.material],
    SEARCH_KW.color[p.color], SEARCH_KW.brand[p.brand_slug],
    p.type === 'bagues' && p.specs && p.specs.size ? 'taille size grosse ' + p.specs.size : '',
    p.type === 'montres' ? ({ femme: 'damenuhr dameshorloge', homme: 'herrenuhr herenhorloge', enfant: 'kinderuhr kinderhorloge' }[p.public] || '') : ''].join(' ');
  const specs = p.specs ? Object.values(p.specs).join(' ') : '';
  p._search = {
    lang: LANG,
    ref: rolfNorm(p.ref).replace(/ /g, ''),
    name: rolfWords(localizedName(p) + ' ' + p.name + ' ' + (p.name_en || '')),
    brand: rolfWords(p.brand),
    kw: rolfWords(kw),
    specs: rolfWords(specs),
    desc: rolfWords(localizedDesc(p) + ' ' + (p.desc || '')),
  };
  return p._search;
}

function rolfEdit1(a, b) {   // true if a and b differ by at most one letter (typo, missing or extra letter, swap)
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length || i === b.length) return true;
  if (a.length === b.length && a[i + 1] === b[i] && a[i] === b[i + 1]) return a.slice(i + 2) === b.slice(i + 2);
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

function rolfQueryTokens(q) {
  const all = rolfWords(q);
  const kept = all.filter(w => !SEARCH_STOP.has(w));
  return kept.length ? kept : all;
}

// Score of a product for a query (0 = not a match). Every word of the query must be found.
function queryScore(p, q, fuzzy) {
  const tokens = Array.isArray(q) ? q : rolfQueryTokens(q);
  if (!tokens.length) return 0;
  const f = rolfSearchFields(p);
  const compact = tokens.join('');
  if (f.ref === compact) return 1000;
  if (compact.length >= 4 && f.ref.startsWith(compact)) return 900;
  const fields = [['name', 30], ['brand', 25], ['kw', 20], ['specs', 10], ['desc', 5]];
  let score = 0;
  for (const t of tokens) {
    let best = 0;
    for (const [k, w] of fields) {
      if (w <= best) continue;
      const words = f[k];
      const hit = t.length < 3 ? words.includes(t) : words.some(x => x.startsWith(t));
      if (hit || (fuzzy && t.length >= 5 && words.some(x => x.length >= 4 && rolfEdit1(t, x)))) best = w;
    }
    if (!best && t.length >= 3 && f.ref.includes(t)) best = 40;
    if (!best) return 0;
    score += best;
  }
  if (rolfNorm(localizedName(p)).startsWith(rolfNorm(Array.isArray(q) ? q.join(' ') : q))) score += 15;
  return score;
}

// Products matching a query, best first; one typo is forgiven only when nothing matches exactly
function rolfSearchList(list, query) {
  const tokens = rolfQueryTokens(query);
  if (!tokens.length) return list;
  const run = fuzzy => list.map(p => ({ p, score: queryScore(p, tokens, fuzzy) })).filter(x => x.score > 0);
  let hits = run(false);
  if (!hits.length) hits = run(true);
  return hits.sort((a, b) => b.score - a.score).map(x => x.p);
}

function searchProducts(query, limit) {
  if (!query.trim() || !CATALOG.length) return [];
  return rolfSearchList(CATALOG, query).slice(0, limit || 50);
}

function renderSearchResults(rawQuery) {
  const box = document.getElementById('searchResults');
  if (!box) return;
  const q = rawQuery.trim();
  if (!q) { box.innerHTML = ''; box.classList.remove('open'); return; }

  if (!CATALOG.length) {
    box.innerHTML = `<p class="search-empty">${STR.searchLoading}</p>`;
    box.classList.add('open');
    return;
  }

  const matches = searchProducts(q, 6);
  if (matches.length === 0) {
    box.innerHTML = `<p class="search-empty">${STR.searchNoResults(escapeHtml(q))}</p>`;
    box.classList.add('open');
    return;
  }

  const rows = matches.map(p => `
    <a class="search-result-row" href="${rolfProductHref(p)}">
      <img class="is-pack" src="${rolfThumb(productImageSrc(p))}" data-full="${productImageSrc(p)}" alt="${escapeHtml(localizedName(p))}" onerror="${ROLF_THUMB_ERR}this.onerror=null;this.src='${productImage(p)}'" />
      <span class="search-result-info">
        <span class="search-result-name">${escapeHtml(localizedName(p))}</span>
        <span class="search-result-meta">${escapeHtml(p.brand)} — ${formatPriceEUR(p.price)}</span>
      </span>
    </a>`).join('');

  box.innerHTML = rows + `<a class="search-result-all" href="collection.html?q=${encodeURIComponent(q)}">${STR.searchSeeAll(escapeHtml(q))}</a>`;
  box.classList.add('open');
}

function initHeaderSearch() {
  const input = document.getElementById('searchInput');
  if (!input) return;
  let debounceTimer;
  input.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => renderSearchResults(input.value), 150);
  });
  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    const nq = rolfNorm(q).replace(/ /g, '');
    const exact = CATALOG.find(p => rolfNorm(p.ref).replace(/ /g, '') === nq);
    location.href = exact
      ? rolfProductHref(exact)
      : `collection.html?q=${encodeURIComponent(q)}`;
  });
}

/* ========== ICONS (line-art SVG, replaces emoji glyphs site-wide) ========== */
const ICONS = {
  search: '<svg viewBox="0 0 20 20" fill="none"><circle cx="9" cy="9" r="6" stroke="currentColor" stroke-width="1.6"/><path d="M17 17l-4.3-4.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  cart: '<svg viewBox="0 0 20 20" fill="none"><path d="M5 7h10l-.8 9.2a1 1 0 01-1 .8H6.8a1 1 0 01-1-.8L5 7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.5 7V5.5a2.5 2.5 0 015 0V7" stroke="currentColor" stroke-width="1.6"/></svg>',
  user: '<svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="6.5" r="3.2" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 17c1-3.6 4-5.4 6.5-5.4s5.5 1.8 6.5 5.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  truck: '<svg viewBox="0 0 20 20" fill="none"><path d="M2.5 6h8v7.5h-8z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M10.5 9h3.3l2.7 2.7v1.8h-6z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="6" cy="14.7" r="1.3" stroke="currentColor" stroke-width="1.4"/><circle cx="13.5" cy="14.7" r="1.3" stroke="currentColor" stroke-width="1.4"/></svg>',
  return: '<svg viewBox="0 0 20 20" fill="none"><path d="M4 10a6 6 0 1 1 1.8 4.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4 14.5V10h4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  shield: '<svg viewBox="0 0 20 20" fill="none"><path d="M10 2.5l6.5 2.3v5c0 4.3-2.8 6.9-6.5 8-3.7-1.1-6.5-3.7-6.5-8v-5L10 2.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7.3 10l1.9 1.9 3.5-3.9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  gem: '<svg viewBox="0 0 20 20" fill="none"><path d="M4 8l3-4.5h6l3 4.5-6 8.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M4 8h12M8 3.5L7 8l3 8.5 3-8.5-1-4.5" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  'badge-check': '<svg viewBox="0 0 20 20" fill="none"><path d="M10 2.2l2.1 1.2 2.4-.2 1 2.2 2.1 1.3-.6 2.3.6 2.3-2.1 1.3-1 2.2-2.4-.2L10 17l-2.1-1.2-2.4.2-1-2.2-2.1-1.3.6-2.3-.6-2.3 2.1-1.3 1-2.2 2.4.2L10 2.2z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M7.3 10l1.9 1.9 3.5-3.9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  gift: '<svg viewBox="0 0 20 20" fill="none"><rect x="3" y="8" width="14" height="8.5" stroke="currentColor" stroke-width="1.5"/><path d="M3 8h14v3H3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M10 8v8.5" stroke="currentColor" stroke-width="1.5"/><path d="M10 8C8.5 8 6.8 7 6.8 5.4a1.8 1.8 0 013.2-1.1c.6.6 1 1.8 0 3.7zM10 8c1.5 0 3.2-1 3.2-2.6a1.8 1.8 0 00-3.2-1.1c-.6.6-1 1.8 0 3.7z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  pin: '<svg viewBox="0 0 20 20" fill="none"><path d="M10 17.5S4 12.2 4 7.8a6 6 0 1112 0c0 4.4-6 9.7-6 9.7z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="10" cy="7.7" r="2.1" stroke="currentColor" stroke-width="1.4"/></svg>',
  mail: '<svg viewBox="0 0 20 20" fill="none"><rect x="2.5" y="4.5" width="15" height="11" rx="1.2" stroke="currentColor" stroke-width="1.5"/><path d="M3.2 5.5l6.8 5.4 6.8-5.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  phone: '<svg viewBox="0 0 20 20" fill="none"><path d="M5 3.5h2.3l1.1 3-1.5 1.4a9 9 0 005.2 5.2l1.4-1.5 3 1.1V15a1.5 1.5 0 01-1.6 1.5A12.5 12.5 0 013.5 5.1 1.5 1.5 0 015 3.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  lock: '<svg viewBox="0 0 20 20" fill="none"><rect x="4.5" y="9" width="11" height="8" rx="1.2" stroke="currentColor" stroke-width="1.5"/><path d="M6.5 9V6.5a3.5 3.5 0 017 0V9" stroke="currentColor" stroke-width="1.5"/></svg>',
  heart: '<svg viewBox="0 0 20 20" fill="none"><path d="M10 17S3 12.4 3 7.8a3.8 3.8 0 017-2.1 3.8 3.8 0 017 2.1C17 12.4 10 17 10 17z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  eye: '<svg viewBox="0 0 20 20" fill="none"><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="10" cy="10" r="2.3" stroke="currentColor" stroke-width="1.5"/></svg>',
  instagram: '<svg viewBox="0 0 20 20" fill="none"><rect x="2.5" y="2.5" width="15" height="15" rx="4" stroke="currentColor" stroke-width="1.5"/><circle cx="10" cy="10" r="3.6" stroke="currentColor" stroke-width="1.5"/><circle cx="14.2" cy="5.8" r="0.9" fill="currentColor"/></svg>',
  facebook: '<svg viewBox="0 0 20 20" fill="none"><path d="M12.5 7h-1.8c-.5 0-1 .4-1 1v1.5H12.5l-.3 2.2h-2V17h-2.4v-5.3H6v-2.2h1.8V8c0-1.8 1.1-3 3-3h1.7V7z" fill="currentColor"/></svg>',
  pinterest: '<svg viewBox="0 0 20 20" fill="none"><path d="M10 2.5a7.5 7.5 0 00-2.7 14.5c-.1-.6-.1-1.6 0-2.3l.9-3.8s-.2-.5-.2-1.1c0-1 .6-1.8 1.4-1.8.6 0 1 .5 1 1.1 0 .7-.4 1.7-.7 2.6-.2.8.4 1.4 1.1 1.4 1.4 0 2.4-1.8 2.4-3.9 0-1.6-1.1-2.8-3-2.8-2.2 0-3.6 1.6-3.6 3.5 0 .6.2 1.1.5 1.4.1.1.1.2.1.4l-.2.6c0 .2-.2.3-.4.2-1-.4-1.5-1.6-1.5-2.9 0-2.2 1.8-4.8 5.5-4.8 2.9 0 4.9 2.1 4.9 4.4 0 3-1.7 5.3-4.2 5.3-.8 0-1.6-.5-1.9-1l-.5 2c-.2.7-.6 1.5-.9 2A7.5 7.5 0 1010 2.5z" fill="currentColor"/></svg>',
  whatsapp: '<svg viewBox="0 0 20 20" fill="none"><path d="M10 2.5a7.4 7.4 0 00-6.4 11.2L2.5 17.5l3.9-1A7.4 7.4 0 1010 2.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.4 6.6c.2-.4.4-.4.6-.4h.4c.1 0 .3 0 .4.3l.6 1.4c0 .1.1.3 0 .4l-.3.4-.3.3c-.1.1-.2.2-.1.4.4.7.9 1.2 1.4 1.6.6.4 1 .6 1.2.6.2.1.3 0 .4-.1l.6-.7c.1-.2.3-.2.4-.1l1.3.6c.2.1.3.2.3.3 0 .2 0 .7-.3 1-.3.4-.9.7-1.4.7-.4 0-.9 0-2-.5a8.7 8.7 0 01-3.4-3c-.5-.7-.7-1.4-.7-2 0-.6.3-1 .5-1.2z" fill="currentColor"/></svg>',
  link: '<svg viewBox="0 0 20 20" fill="none"><path d="M8.5 11.5a3.3 3.3 0 004.7 0l2.4-2.4a3.3 3.3 0 00-4.7-4.7l-.9.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M11.5 8.5a3.3 3.3 0 00-4.7 0l-2.4 2.4a3.3 3.3 0 004.7 4.7l.9-.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  share: '<svg viewBox="0 0 20 20" fill="none"><path d="M10 12.5V3M6.5 6.5L10 3l3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 9.5H4v7.5h12V9.5h-1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  tiktok: '<svg viewBox="0 0 20 20" fill="none"><circle cx="7.5" cy="14.5" r="2.3" stroke="currentColor" stroke-width="1.5"/><path d="M9.8 14.5V3.5h1c.3 2 1.7 3.4 3.7 3.7v2c-1.4-.1-2.7-.6-3.7-1.5v6.8" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  ring: '<svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="12.5" r="5" stroke="currentColor" stroke-width="1.5"/><path d="M7.3 7.5L10 3l2.7 4.5-2.7 2.2-2.7-2.2z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  bracelet: '<svg viewBox="0 0 20 20" fill="none"><circle cx="6.5" cy="7" r="2.6" stroke="currentColor" stroke-width="1.4"/><circle cx="13.5" cy="7" r="2.6" stroke="currentColor" stroke-width="1.4"/><circle cx="6.5" cy="13.5" r="2.6" stroke="currentColor" stroke-width="1.4"/><circle cx="13.5" cy="13.5" r="2.6" stroke="currentColor" stroke-width="1.4"/></svg>',
  necklace: '<svg viewBox="0 0 20 20" fill="none"><path d="M3.5 4c0 5 2.9 8 6.5 8s6.5-3 6.5-8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="14.3" r="2" stroke="currentColor" stroke-width="1.4"/></svg>',
  sparkle: '<svg viewBox="0 0 20 20" fill="none"><path d="M10 2.5c.5 3.3 1.7 4.5 5 5-3.3.5-4.5 1.7-5 5-.5-3.3-1.7-4.5-5-5 3.3-.5 4.5-1.7 5-5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  gear: '<svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="2.6" stroke="currentColor" stroke-width="1.4"/><path d="M10 3.3v2M10 14.7v2M16.7 10h-2M5.3 10h-2M14.7 5.3l-1.4 1.4M6.7 13.3l-1.4 1.4M14.7 14.7l-1.4-1.4M6.7 6.7L5.3 5.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  leaf: '<svg viewBox="0 0 20 20" fill="none"><path d="M16 4C8 4 4 8.5 4 14.5c6 0 10.5-4 10.5-10.5-2.5 2-5 5-6.5 8" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  trophy: '<svg viewBox="0 0 20 20" fill="none"><path d="M6 4h8v4.5a4 4 0 01-8 0V4z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M6 5H3.5v1.5A2.5 2.5 0 006 9M14 5h2.5v1.5A2.5 2.5 0 0114 9" stroke="currentColor" stroke-width="1.4"/><path d="M10 12.5v2.5M7 17h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  ribbon: '<svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="6" r="3.3" stroke="currentColor" stroke-width="1.5"/><path d="M7.5 8.5L5.5 17l4.5-2.3 4.5 2.3-2-8.5" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  warning: '<svg viewBox="0 0 20 20" fill="none"><path d="M10 3l8 14H2L10 3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M10 8.5v3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="14.5" r="0.9" fill="currentColor"/></svg>',
  pencil: '<svg viewBox="0 0 20 20" fill="none"><path d="M12.5 3.5l4 4-9 9-4.3 1 .7-4.3 8.6-9.7z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M11 5l4 4" stroke="currentColor" stroke-width="1.4"/></svg>',
  ruler: '<svg viewBox="0 0 20 20" fill="none"><rect x="2.5" y="7" width="15" height="6" rx="1" stroke="currentColor" stroke-width="1.4" transform="rotate(-10 10 10)"/><path d="M6 8.3l.6 1.8M9 7.7l.6 1.8M12 7.1l.6 1.8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" transform="rotate(-10 10 10)"/></svg>',
  family: '<svg viewBox="0 0 20 20" fill="none"><circle cx="6.5" cy="6" r="2" stroke="currentColor" stroke-width="1.4"/><circle cx="13.5" cy="6" r="2" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="12.5" r="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M3 16c.5-2.5 2-4 3.5-4s3 1.5 3.5 4M10 16.5c.4-1.8 1.4-2.8 3.5-2.8s3.1 1 3.5 2.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  tag: '<svg viewBox="0 0 20 20" fill="none"><path d="M3 3h6.5l7.5 7.5-6.5 6.5L3 9.5V3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="6.5" cy="6.5" r="1.1" fill="currentColor"/></svg>',
  filter: '<svg viewBox="0 0 20 20" fill="none"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="7" cy="5" r="1.8" fill="currentColor" stroke="var(--white,#fff)" stroke-width="1"/><circle cx="14" cy="10" r="1.8" fill="currentColor" stroke="var(--white,#fff)" stroke-width="1"/><circle cx="9" cy="15" r="1.8" fill="currentColor" stroke="var(--white,#fff)" stroke-width="1"/></svg>',
  chevron: '<svg viewBox="0 0 20 20" fill="none"><path d="M5.5 7.5L10 12l4.5-4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

function rolfToggleFilters(force) {
  const sidebar = document.querySelector('.filters-sidebar');
  const btn = document.getElementById('filterToggleBtn');
  if (!sidebar) return;
  const open = typeof force === 'boolean' ? sidebar.classList.toggle('open', force) : sidebar.classList.toggle('open');
  if (btn) btn.classList.toggle('active', open);
  document.body.classList.toggle('filters-open', open);
  rolfLockPageScroll(open && window.matchMedia('(max-width: 900px)').matches);
}

// Freezes the page behind the mobile filter sheet so swipes scroll the sheet (iOS ignores overflow:hidden on body).
let _rolfLockedY = null;
function rolfLockPageScroll(lock) {
  const b = document.body.style;
  if (lock && _rolfLockedY === null) {
    _rolfLockedY = window.scrollY;
    Object.assign(b, { position: 'fixed', top: `-${_rolfLockedY}px`, left: '0', right: '0', width: '100%' });
  } else if (!lock && _rolfLockedY !== null) {
    const y = _rolfLockedY;
    _rolfLockedY = null;
    Object.assign(b, { position: '', top: '', left: '', right: '', width: '' });
    window.scrollTo({ top: y, behavior: 'instant' });
  }
}

function renderIcons(root) {
  (root || document).querySelectorAll('[data-icon]').forEach(el => {
    const svg = ICONS[el.dataset.icon];
    if (svg) el.innerHTML = svg;
  });
  rolfA11yNames(root);
}
// Icon-only buttons and links get a name read by screen readers (heart, eye, sort menu…)
function rolfA11yNames(root) {
  (root || document).querySelectorAll('.qa-btn, #sortSelect, .cart-hdr-close, .filters-close').forEach(el => {
    if (el.getAttribute('aria-label') || el.tagName !== 'SELECT' && el.textContent.trim().length > 1 && !/^[✕×]$/.test(el.textContent.trim())) return;
    const name = el.closest('.product-card')?.querySelector('.product-name')?.textContent.trim() || '';
    let label = '';
    if (el.id === 'sortSelect') label = tr('sortLabel', 'Sort products', 'Trier les produits');
    else if (el.matches('.cart-hdr-close, .filters-close')) label = tr('closeLabel', 'Close', 'Fermer');
    else if (el.tagName === 'A') label = tr('viewProduct', 'View the product', 'Voir le produit') + (name ? ' : ' + name : '');
    else label = tr('wishTitle', 'My wishlist', 'Mes favoris') + (name ? ' : ' + name : '');
    el.setAttribute('aria-label', label);
  });
}

/* ========== PRODUCT PAGE HELPERS ========== */
const SPEC_LABELS = BASE_LANG === 'en' ? {
  brand: 'Brand', ref: 'Reference', ean: 'EAN', type: 'Type', public: 'For', model: 'Model', collection: 'Collection',
  display: 'Display', movement: 'Movement', case: 'Case', diameter: 'Case size', case_thickness: 'Case thickness', bezel: 'Bezel',
  dial: 'Dial', strap: 'Strap', strap_width: 'Strap width', glass: 'Glass', water: 'Water resistance', clasp: 'Clasp',
  metal: 'Metal', metal_color: 'Metal finish', stone_type: 'Stone', stone_color: 'Stone colour', length: 'Length', width: 'Width',
  thickness: 'Thickness', height: 'Height', size: 'Available sizes', weight: 'Weight', sale_unit: 'Sold', app: 'App',
  bluetooth_name: 'Bluetooth name', edition: 'Edition', material: 'Material', color: 'Colour', style: 'Style',
} : {
  brand: 'Marque', ref: 'Référence', ean: 'EAN', type: 'Type', public: 'Public', model: 'Modèle', collection: 'Collection',
  display: 'Affichage', movement: 'Mouvement', case: 'Boîtier', diameter: 'Taille du boîtier', case_thickness: 'Épaisseur du boîtier', bezel: 'Lunette',
  dial: 'Cadran', strap: 'Bracelet', strap_width: 'Largeur du bracelet', glass: 'Verre', water: 'Étanchéité', clasp: 'Fermoir',
  metal: 'Métal', metal_color: 'Finition du métal', stone_type: 'Pierre', stone_color: 'Couleur de la pierre', length: 'Longueur', width: 'Largeur',
  thickness: 'Épaisseur', height: 'Hauteur', size: 'Tailles disponibles', weight: 'Poids', sale_unit: 'Vendu', app: 'Application',
  bluetooth_name: 'Nom Bluetooth', edition: 'Édition', material: 'Matière', color: 'Couleur', style: 'Style',
};
if (I18N.SPEC_LABELS) Object.assign(SPEC_LABELS, I18N.SPEC_LABELS);

const SPEC_VALUE_EN = {
  'Or 14 carats (585 ‰)': '14-carat gold (585‰)', 'Doré': 'Gold-plated', 'Rhodié': 'Rhodium-plated', 'Mousqueton': 'Lobster clasp', 'Crochet': 'Hook', 'Poussette': 'Push-back',
  'Tourmaline': 'Tourmaline', 'Spinelle noire': 'Black spinel', 'Spinelle': 'Spinel', 'Amazonite': 'Amazonite', 'Onyx vert': 'Green onyx',
  'Quartz fumé': 'Smoky quartz', 'Perles': 'Pearls', 'Emeraude': 'Emerald', 'Rubis': 'Ruby', 'Saphir': 'Sapphire', 'Diamant': 'Diamond',
  "Perle Naturelle d'eau douce": 'Natural freshwater pearl', 'Topaze blanche': 'White topaz',
  'Multi': 'Multicolour', 'Noir': 'Black', 'Bleu clair': 'Light blue', 'Vert': 'Green', 'Taupe': 'Taupe', 'Rouge': 'Red', 'Bleu': 'Blue',
  'Jaune': 'Yellow', 'Nacré': 'Pearly',
  'Collection Pierres Naturelles': 'Natural Stones Collection', 'Collection Perles Naturelles': 'Natural Pearls Collection',
  'Collection Pierres Précieuses': 'Precious Stones Collection', 'Collection Diamant Noir': 'Black Diamond Collection',
};

function rolfSpecValue(key, v) {
  if (key === 'edition') return v === 'limited' ? tr('limited', 'Limited edition', 'Édition limitée') : v;
  if (key === 'sale_unit') return tr('single', 'Individually (single earring)', "À l'unité");
  if (LANG === 'fr') return v;
  const map = I18N.SPEC_VALUE || SPEC_VALUE_EN;
  v = String(v).split(' + ').map(x => map[x] || SPEC_VALUE_EN[x] || x).join(' + ');
  if (I18N.specValue) return I18N.specValue(v);
  return v.replace(/(\d),(\d)/g, '$1.$2').replace(/\(Taille (\d+)\)/g, '(size $1)').replace(/^Jusqu'à /, 'Up to ');
}

const SPEC_KEY_MAP = { water_resistance: 'water' };
const SPEC_ORDER = ['collection', 'metal', 'model', 'display', 'movement', 'case', 'diameter', 'case_thickness', 'bezel', 'dial', 'strap', 'strap_width',
  'glass', 'water', 'clasp', 'metal_color', 'stone_type', 'stone_color', 'length', 'width', 'thickness', 'height', 'size', 'weight',
  'sale_unit', 'app', 'bluetooth_name', 'edition'];

const SPEC_RULES = [
  ['water', /(\b\d+\s*(atm|bar)\b|étanch|water[- ]resist)/i],
  ['movement', /\b(mouvement|movement)\b/i],
  ['display', /^(analogique|analog|digital|numérique)\b/i],
  ['case', /\b(bo[iî]tier|case)\b/i],
  ['bezel', /\b(lunette|bezel)\b/i],
  ['dial', /\b(cadran|dial)\b/i],
  ['strap', /\b(bracelet|strap|cordon)\b/i, 'montres'],
  ['glass', /\b(verre|glass|crystal)\b/i],
  ['clasp', /\b(fermoir|clasp)\b/i],
];

function rolfParseDescSpecs(p) {
  const text = localizedDesc(p).trim();
  const parts = text.split(/\s*,\s*(?!\d)/).map(x => x.trim()).filter(Boolean);
  if (text.endsWith('…')) parts.pop();
  const out = new Map();
  parts.forEach((seg, i) => {
    if (i === 0 && /^[A-Z0-9][A-Z0-9 '&.\-]{2,}$/.test(seg) && !/^(ATM|GMT)$/.test(seg)) { out.set('model', seg); return; }
    const rule = SPEC_RULES.find(([, re, onlyType]) => re.test(seg) && (!onlyType || onlyType === p.type));
    if (!rule || out.has(rule[0])) return;
    let val = seg.replace(/^(mouvement|bo[iî]tier|cadran|lunette|bracelet|verre|fermoir|étanchéité)\s*:?\s*/i, '').replace(/^(en|de)\s+/i, '');
    val = val.charAt(0).toUpperCase() + val.slice(1);
    out.set(rule[0], val);
    if (rule[0] === 'case') {
      const m = seg.match(/(\d+(?:[.,]\d+)?)\s*mm\b/i);
      if (m) out.set('diameter', `${m[1]} mm`);
    }
  });
  return Array.from(out.entries());
}

function rolfProductSpecs(p) {
  const L = SPEC_LABELS;
  const merged = new Map();
  Object.entries(p.specs || {}).forEach(([k, v]) => { if (v) merged.set(SPEC_KEY_MAP[k] || k, rolfSpecValue(k, v)); });
  rolfParseDescSpecs(p).forEach(([k, v]) => { if (!merged.has(k)) merged.set(k, v); });
  const detail = SPEC_ORDER.filter(k => merged.has(k) && L[k]).map(k => [L[k], merged.get(k)]);
  return [
    [L.brand, p.brand],
    [L.ref, p.ref],
    [L.ean, p.ean],
    [L.type, TYPE_LABELS_SINGULAR[p.type] || p.type],
    [L.public, PUBLIC_LABELS[p.public] || p.public],
    ...detail,
    [L.material, MATERIAL_LABELS[p.material] || p.material],
    [L.color, COLOR_LABELS[p.color] || p.color],
    [L.style, STYLE_LABELS[p.style] || p.style],
  ].filter(([, v]) => v);
}

let _rolfGalleryFallback = '';

function rolfInitProductGallery(p) {
  const main = document.getElementById('productMainImg');
  const thumbsEl = document.getElementById('productThumbs');
  const box = document.querySelector('.product-gallery-main');
  if (!main || !thumbsEl) return;
  const name = escapeHtml(localizedName(p));
  const imgs = productImages(p, 'page');
  _rolfGalleryFallback = productImageFallback(p);
  main.src = imgs[0]; main.alt = localizedName(p);
  main.classList.toggle('is-pack', rolfIsPackshot(imgs[0]));
  main.onerror = () => { main.onerror = null; main.src = _rolfGalleryFallback; };
  thumbsEl.innerHTML = imgs.map((src, i) =>
    `<button type="button" class="product-thumb${i === 0 ? ' active' : ''}" onclick="rolfGalleryGo(this)"><img${rolfIsPackshot(src) ? ' class="is-pack"' : ''} src="${src}" alt="${name}"${i ? ' loading="lazy"' : ''} onerror="${i ? "this.closest('button').remove();rolfGalleryCounter()" : `this.onerror=null;this.src='${_rolfGalleryFallback}'`}" /></button>`
  ).join('');
  if (box && !box.querySelector('.gallery-counter')) {
    box.insertAdjacentHTML('beforeend', '<span class="gallery-counter"></span>');
    let x0 = null, y0 = null;
    box.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    let lastTap = 0;
    box.addEventListener('touchend', e => {
      if (x0 === null) return;
      const t0 = e.changedTouches[0];
      const dx = t0.clientX - x0, dy = t0.clientY - y0;
      x0 = null;
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
        const now = Date.now();
        if (now - lastTap < 320) { e.preventDefault(); rolfToggleZoom(box, t0.clientX, t0.clientY); lastTap = 0; }
        else lastTap = now;
        return;
      }
      if (box.classList.contains('zoomed')) return;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) rolfGalleryStep(dx < 0 ? 1 : -1);
    });
    // Zoomed on a phone: drag the photo, it follows the finger (like the Photos app)
    let drag = null;
    box.addEventListener('touchstart', e => {
      if (!box.classList.contains('zoomed')) return;
      const o = (box.querySelector('img').style.transformOrigin || '50% 50%').split(' ').map(parseFloat);
      drag = { x: e.touches[0].clientX, y: e.touches[0].clientY, ox: o[0], oy: o[1] };
    }, { passive: true });
    box.addEventListener('touchmove', e => {
      if (!box.classList.contains('zoomed') || !drag) return;
      e.preventDefault();
      const r = box.getBoundingClientRect(), k = 100 / 1.6; // scale 2.6 → content moves 1:1 with the finger
      const ox = Math.min(100, Math.max(0, drag.ox - (e.touches[0].clientX - drag.x) / r.width * k));
      const oy = Math.min(100, Math.max(0, drag.oy - (e.touches[0].clientY - drag.y) / r.height * k));
      box.querySelector('img').style.transformOrigin = `${ox}% ${oy}%`;
    }, { passive: false });
    // Computer: drag the photo with the mouse (or swipe sideways on a trackpad) to see the next one
    let mx = null;
    box.addEventListener('dragstart', e => e.preventDefault());
    box.addEventListener('mousedown', e => { if (e.button === 0 && !box.classList.contains('zoomed')) mx = { x: e.clientX, y: e.clientY }; });
    window.addEventListener('mouseup', e => {
      if (!mx) return;
      const dx = e.clientX - mx.x, dy = e.clientY - mx.y;
      mx = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { box.dataset.dragged = '1'; rolfGalleryStep(dx < 0 ? 1 : -1); setTimeout(() => delete box.dataset.dragged, 400); }
    });
    let wx = 0, wLock = 0;
    box.addEventListener('wheel', e => {
      if (box.classList.contains('zoomed') || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      if (Date.now() < wLock) return;
      wx += e.deltaX;
      if (Math.abs(wx) > 60) { rolfGalleryStep(wx > 0 ? 1 : -1); wx = 0; wLock = Date.now() + 500; }
    }, { passive: false });
    box.addEventListener('dblclick', e => { if (!box.dataset.dragged) rolfToggleZoom(box, e.clientX, e.clientY); });
    box.addEventListener('mousemove', e => { if (box.classList.contains('zoomed')) rolfZoomAt(box, e.clientX, e.clientY); });
    box.insertAdjacentHTML('beforeend', `<span class="zoom-hint">${matchMedia('(hover: hover)').matches ? tr('zoomClick', 'Double-click to zoom', 'Double-cliquez pour zoomer') : tr('zoom', 'Double tap to zoom', 'Double-tap pour zoomer')}</span>`);
  }
  box && box.classList.remove('zoomed');
  rolfGalleryCounter();
}

function rolfZoomAt(box, x, y) {
  const r = box.getBoundingClientRect();
  const px = Math.min(100, Math.max(0, (x - r.left) / r.width * 100));
  const py = Math.min(100, Math.max(0, (y - r.top) / r.height * 100));
  box.querySelector('img').style.transformOrigin = `${px}% ${py}%`;
}

function rolfToggleZoom(box, x, y) {
  const on = !box.classList.contains('zoomed');
  if (on) rolfZoomAt(box, x, y);
  box.classList.toggle('zoomed', on);
}

function rolfGalleryThumbs() { return Array.from(document.querySelectorAll('#productThumbs .product-thumb')); }

function rolfGalleryGo(thumb) {
  const img = thumb && thumb.querySelector('img');
  if (!img) return;
  switchProductImg(img.currentSrc || img.src, thumb, _rolfGalleryFallback);
  rolfGalleryCounter();
}

function rolfGalleryStep(dir) {
  const thumbs = rolfGalleryThumbs();
  if (thumbs.length < 2) return;
  const cur = Math.max(0, thumbs.findIndex(t => t.classList.contains('active')));
  rolfGalleryGo(thumbs[(cur + dir + thumbs.length) % thumbs.length]);
}

function rolfGalleryCounter() {
  const el = document.querySelector('.product-gallery-main .gallery-counter');
  if (!el) return;
  const thumbs = rolfGalleryThumbs();
  const cur = Math.max(0, thumbs.findIndex(t => t.classList.contains('active')));
  el.textContent = thumbs.length > 1 ? `${cur + 1} / ${thumbs.length}` : '';
  el.style.display = thumbs.length > 1 ? '' : 'none';
}

function rolfInitBackLink() {
  const a = document.getElementById('backLink');
  if (!a) return;
  let ref = null;
  try { ref = document.referrer ? new URL(document.referrer) : null; } catch (e) {}
  if (ref && ref.origin === location.origin && ref.href !== location.href) {
    a.href = ref.href;
    a.addEventListener('click', e => {
      if (history.length > 1) { e.preventDefault(); history.back(); }
    });
  }
}

const VIEWED_KEY = 'rolf_viewed';

function rolfGetViewed() {
  try { const v = JSON.parse(localStorage.getItem(VIEWED_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}

function rolfRecordView(ref) {
  try {
    const v = rolfGetViewed().filter(r => r !== ref);
    v.unshift(ref);
    localStorage.setItem(VIEWED_KEY, JSON.stringify(v.slice(0, 20)));
  } catch (e) {}
}

function rolfSimilarity(a, b) {
  let s = 0;
  if (a.brand_slug === b.brand_slug) s += 3;
  if (a.type === b.type) s += 3;
  if (a.public === b.public) s += 2;
  if (a.style === b.style) s += 1.5;
  if (a.color === b.color) s += 1;
  if (a.material === b.material) s += 1;
  const hi = Math.max(a.price, b.price) || 1;
  s += 2 * (1 - Math.min(1, Math.abs(a.price - b.price) / hi));
  return s;
}

// Score = 50% similarity to the product on screen + 50% recency-weighted similarity to the visitor's last viewed products;
// when there is a history, the last slot goes to the best match for that history alone.
function rolfRecommend(p, all, n) {
  const byRef = new Map(all.map(x => [x.ref, x]));
  const hist = rolfGetViewed().filter(r => r !== p.ref).map(r => byRef.get(r)).filter(Boolean).slice(0, 10);
  const histRefs = new Set(hist.map(h => h.ref));
  const histScore = c => {
    let acc = 0, w = 0;
    hist.forEach((h, i) => { const wi = 1 / (i + 1); acc += wi * rolfSimilarity(c, h); w += wi; });
    return w ? acc / w : 0;
  };
  const pool = all.filter(c => c.ref !== p.ref && !histRefs.has(c.ref) && c.img);
  const rank = fn => pool.map(c => ({ c, score: fn(c) })).sort((a, b) => b.score - a.score).map(x => x.c);
  const picked = [], names = new Set([localizedName(p)]);
  const take = (list, upto) => {
    for (const c of list) {
      if (picked.length >= upto) break;
      const key = localizedName(c);
      if (names.has(key)) continue;
      names.add(key); picked.push(c);
    }
  };
  if (hist.length) {
    take(rank(c => 0.5 * rolfSimilarity(c, p) + 0.5 * histScore(c)), n - 1);
    take(rank(histScore), n);
  } else {
    take(rank(c => rolfSimilarity(c, p)), n);
  }
  return picked;
}

// Suggestions use the same large cards as the catalogue
function rolfFillSuggestGrid(grid, list) {
  grid.classList.add('suggest-grid');
  grid.innerHTML = list.map(renderProductCard).join('');
  renderIcons(grid);
  rolfObserveTracks(grid);
}

function rolfRenderProductSuggestions(p, all) {
  all = all.filter(rolfIsListed);
  const recSection = document.getElementById('crossSellSection');
  const recs = rolfRecommend(p, all, 4);
  const grid = document.getElementById('crossSellGrid');
  // Generated product pages already list similar products in the HTML: keep them for a first visit,
  // personalise once the visitor has a viewing history.
  const keepStatic = grid && grid.querySelector('[data-static]') && !rolfGetViewed().some(r => r !== p.ref);
  if (recSection && keepStatic) {
    // Same products as the HTML (kept for search engines), redrawn as full cards so their photos can be swiped
    const file = h => String(h || '').split('/').pop();
    const byFile = new Map(all.map(x => [file(rolfProductHref(x)), x]));
    const same = [...grid.querySelectorAll('[data-static] a.card-track')].map(a => byFile.get(file(a.getAttribute('href'))));
    if (same.length && same.every(Boolean)) rolfFillSuggestGrid(grid, same);
  } else if (recSection) {
    if (recs.length) rolfFillSuggestGrid(grid, recs);
    else recSection.style.display = 'none';
  }
  const recentSection = document.getElementById('recentSection');
  if (recentSection) {
    const byRef = new Map(all.map(x => [x.ref, x]));
    const recent = rolfGetViewed().filter(r => r !== p.ref).map(r => byRef.get(r)).filter(Boolean).slice(0, 4);
    if (recent.length >= 2) {
      rolfFillSuggestGrid(document.getElementById('recentGrid'), recent);
      recentSection.style.display = '';
    } else {
      recentSection.style.display = 'none';
    }
  }
  rolfRecordView(p.ref);
}

/* ========== INIT ========== */
updateCartUI();
// Back from Stripe after cancelling: reopen the cart where the visitor left it.
if (new URLSearchParams(location.search).has('panier')) openCart();
loadCatalog();
initCollectionCatalog();
initHeaderSearch();
rolfInitBackLink();
renderIcons();

/* FAQ (contact page): tap a question to open or close its answer */
document.querySelectorAll('.faq-item').forEach(item => {
  item.setAttribute('role', 'button');
  item.setAttribute('tabindex', '0');
  const toggle = () => item.classList.toggle('open');
  item.addEventListener('click', toggle);
  item.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
});

/* ========== ORDER CONFIRMATION: ask for a review of each item bought ========== */
(function rolfReviewAsk() {
  const box = document.getElementById('reviewAsk');
  if (!box) return;
  let items = [];
  try { items = JSON.parse(localStorage.getItem('rolf_last_order') || '[]'); } catch (e) {}
  if (!items.length) return;
  box.innerHTML = `<h2>${escapeHtml(tr('reviewAskTitle', 'Your opinion helps other customers', 'Votre avis aide les autres clients'))}</h2>`
    + `<p>${escapeHtml(tr('reviewAskText', 'Once you have received your order, tell us what you think:', 'Une fois votre commande reçue, dites-nous ce que vous en pensez :'))}</p>`
    + items.map(i => `<a class="review-ask-item" href="${SITE_ROOT}${LANG === 'fr' ? '' : LANG + '/'}product.html?ref=${encodeURIComponent(i.ref)}#avis">`
      + `<img src="${SITE_ROOT}images/products/${encodeURIComponent(i.img || '')}" alt="" onerror="this.style.visibility='hidden'" />`
      + `<span>${escapeHtml(i.name)}</span><strong>${escapeHtml(tr('reviewAskBtn', 'Review →', 'Donner mon avis →'))}</strong></a>`).join('');
})();

/* ========== SHARE (product pages): Pinterest, WhatsApp, Facebook, copy link ========== */
// Jewellery and watches travel by image: every pin or message brings visitors back for years.
(function rolfShareBar() {
  const row = document.querySelector('.atc-row');
  if (!row || !document.getElementById('addToCartBtn')) return;
  const build = () => {
    const url = (document.querySelector('link[rel="canonical"]') || {}).href || location.href.split('#')[0];
    const name = (document.getElementById('productName') || document.querySelector('h1') || {}).textContent || document.title;
    const img = document.getElementById('productMainImg');
    const media = img && img.src ? new URL(img.getAttribute('src'), location.href).href : '';
    const text = `${name.trim()} — ROLF`;
    const e = encodeURIComponent;
    const links = [
      ['pinterest', 'Pinterest', `https://www.pinterest.com/pin/create/button/?url=${e(url)}&media=${e(media)}&description=${e(text)}`],
      ['whatsapp', 'WhatsApp', `https://wa.me/?text=${e(text + ' ' + url)}`],
      ['facebook', 'Facebook', `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`],
    ];
    const bar = document.createElement('div');
    bar.className = 'share-bar';
    bar.innerHTML = `<span class="share-label">${escapeHtml(tr('share', 'Share', 'Partager'))}</span>`
      + (navigator.share ? `<button type="button" class="share-btn" data-act="native" aria-label="${escapeHtml(tr('share', 'Share', 'Partager'))}"><span data-icon="share"></span></button>` : '')
      + links.map(([icon, label, href]) => `<a class="share-btn" href="${href}" target="_blank" rel="noopener" aria-label="${label}" title="${label}"><span data-icon="${icon}"></span></a>`).join('')
      + `<button type="button" class="share-btn" data-act="copy" aria-label="${escapeHtml(tr('copyLink', 'Copy link', 'Copier le lien'))}" title="${escapeHtml(tr('copyLink', 'Copy link', 'Copier le lien'))}"><span data-icon="link"></span></button>`;
    bar.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-act]');
      if (!b) return;
      if (b.dataset.act === 'native') navigator.share({ title: text, url }).catch(() => {});
      else {
        navigator.clipboard?.writeText(url).catch(() => {});
        const lab = bar.querySelector('.share-label');
        lab.textContent = STR.copied;
        setTimeout(() => { lab.textContent = tr('share', 'Share', 'Partager'); }, 2000);
      }
    });
    (document.querySelector('.share-bar') || {}).remove?.();
    row.insertAdjacentElement('afterend', bar);
    if (typeof renderIcons === 'function') renderIcons(bar);
  };
  // the product name and photo are filled in by the page script: build once they are there
  window.addEventListener('load', () => setTimeout(build, 300));
})();

/* ========== STICKY BUY BAR (phone, product page) ==========
   The « Add to cart » button sits below the photos and the text: once it has left the screen,
   a slim bar at the bottom repeats it (same label, same price, same action). Nothing else moves. */
(function rolfStickyBuy() {
  const main = document.getElementById('addToCartBtn');
  if (!main || !('IntersectionObserver' in window)) return;
  const bar = document.createElement('div');
  bar.className = 'sticky-buy';
  bar.setAttribute('aria-hidden', 'true');
  bar.innerHTML = '<span class="sticky-buy-name"></span><button type="button" class="btn btn-gold" tabindex="-1"></button>';
  document.body.appendChild(bar);
  const btn = bar.querySelector('button');
  const name = bar.querySelector('.sticky-buy-name');
  const sync = () => {
    btn.textContent = main.textContent;
    btn.disabled = main.disabled;
    name.textContent = (document.getElementById('productName') || document.querySelector('h1') || {}).textContent || '';
  };
  sync();
  new MutationObserver(sync).observe(main, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  let offScreen = false;
  const show = () => bar.classList.toggle('show', offScreen && !main.disabled && !!main.textContent.trim());
  new IntersectionObserver(([e]) => { offScreen = !e.isIntersecting; show(); }).observe(main);
  new MutationObserver(show).observe(main, { attributes: true, childList: true });
  btn.addEventListener('click', () => {
    const sizeRow = document.getElementById('sizeRow');
    const sizeSel = document.getElementById('productSize');
    if (sizeRow && sizeRow.style.display !== 'none' && sizeSel && !sizeSel.value) {
      // a ring: the size is chosen next to the main button
      main.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => main.click(), 400);
      return;
    }
    main.click();
  });
})();

/* Contact page opened from the cart with « Ask for a quote »: the message is already written */
(function rolfQuotePrefill() {
  if (!/[?&]devis=1\b/.test(location.search)) return;
  const form = document.querySelector('form[onsubmit*="handleContact"]');
  const area = form && form.querySelector('textarea');
  if (!area) return;
  let msg = '';
  try { msg = sessionStorage.getItem('rolf_quote_msg') || ''; } catch (e) {}
  if (msg && !area.value) area.value = msg;
  const sel = form.querySelector('select');
  if (sel) sel.selectedIndex = sel.options.length - 1;     // « Other »
  setTimeout(() => form.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
})();
rolfA11yNames(document);
