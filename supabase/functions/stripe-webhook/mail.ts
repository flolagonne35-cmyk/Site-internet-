// ROLF — les 2 e-mails envoyés à chaque commande payée, aux couleurs du site :
//   • orderSheet()   : le bon de commande pour la boutique (contact@maisonrolf.com), à transférer tel quel
//                      à l'expéditeur : cadre « À expédier », articles avec photo, totaux, 2 adresses ;
//   • customerMail() : la confirmation envoyée au client (« Merci pour votre commande »).
// Tout le contenu venu du client ou de Stripe passe par esc() (affiché comme du texte, jamais du code).
// Aucune donnée de carte bancaire n'est connue ni affichée.

export const SITE = "https://maisonrolf.com";
const GREEN = "#144036", GOLD = "#c9a177", CREAM = "#f5f3ef", INK = "#1a1a1a", GREY = "#666666", LINE = "#e2e2e2";
const SERIF = "'Playfair Display',Georgia,'Times New Roman',serif";
const SANS = "Helvetica,Arial,sans-serif";
const FIVE_YEAR = new Set(["jdm-military", "jacques-du-manoir"]);   // garantie 5 ans (montres)

export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const line1 = (v: unknown, max = 200) => String(v ?? "").replace(/[\r\n\t\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
export const eur = (cents: number) => (Math.round(cents) / 100).toFixed(2).replace(".", ",").replace(",00", "") + " €";

export type Product = { ref: string; name: string; brand: string; brand_slug: string; type?: string; img?: string; slug?: string; slug_en?: string };
export type Line = { name: string; ref: string; size: string; qty: number; unit: number; total: number; img: string; url: string; warranty: string };
export type Address = { name: string; lines: string[] };
export type Order = {
  number: string; date: string; lang: "fr" | "en"; payment: string;
  lines: Line[]; products: number; discount: number; shipping: number; shippingLabel: string; total: number;
  ship: Address; bill: Address; email: string; phone: string;
  delivery: string;            // « entre le mardi 15 et le jeudi 17 décembre », vide si inconnu
  stripeUrl: string;
  invoice?: string;            // n° de facture F-AAAA-NNNN (vide si la base n'a pas répondu)
  invoiceUrl?: string;         // lien de téléchargement de la facture PDF (e-mail client)
};

const T = {
  fr: {
    hello: (n: string) => `Merci pour votre commande, ${n} !`,
    intro: "Nous avons bien reçu votre paiement. Votre commande est en préparation avec le plus grand soin.",
    order: "Commande", placed: "passée le", payment: "Paiement",
    ref: "Réf.", size: "Taille", qty: "Qté", warranty: "Garantie",
    products: "Produits", discount: "Réduction", shipping: "Livraison", vat: "TVA non applicable, art. 293 B du CGI", total: "Total payé",
    shipTo: "Livraison à", delivery: "Livraison estimée",
    trust: ["Distributeur officiel", "Garantie fabricant", "Retours sous 30 jours", "Paiement sécurisé"],
    help: "Une question sur votre commande ? Répondez simplement à cet e-mail ou écrivez-nous à",
    account: "Suivre mes commandes", invoice: "Télécharger ma facture (PDF)", legal: "Conditions générales de vente",
    free: "Offerte",
  },
  en: {
    hello: (n: string) => `Thank you for your order, ${n}!`,
    intro: "We have received your payment. Your order is being prepared with the greatest care.",
    order: "Order", placed: "placed on", payment: "Payment",
    ref: "Ref.", size: "Size", qty: "Qty", warranty: "Warranty",
    products: "Products", discount: "Discount", shipping: "Delivery", vat: "VAT not applicable, art. 293 B of the French Tax Code", total: "Total paid",
    shipTo: "Delivering to", delivery: "Estimated delivery",
    trust: ["Official retailer", "Manufacturer warranty", "30-day returns", "Secure payment"],
    help: "A question about your order? Simply reply to this email or write to us at",
    account: "Track my orders", invoice: "Download my invoice (PDF)", legal: "Terms and conditions of sale",
    free: "Free",
  },
};

export function warrantyOf(p: Product | undefined, lang: "fr" | "en"): string {
  if (!p) return "";
  const years = p.type === "montres" ? (FIVE_YEAR.has(p.brand_slug) ? 5 : 2) : 1;
  return lang === "fr" ? `${years} an${years > 1 ? "s" : ""}` : `${years} year${years > 1 ? "s" : ""}`;
}

// Jours ouvrés (lundi-vendredi) ajoutés à une date
export function addBusinessDays(from: Date, n: number): Date {
  const d = new Date(from);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) left--;
  }
  return d;
}

export function deliveryText(from: Date, min: number, max: number, lang: "fr" | "en"): string {
  if (!(min > 0 && max >= min)) return "";
  const loc = lang === "fr" ? "fr-FR" : "en-GB";
  const f = (d: Date) => d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
  const a = addBusinessDays(from, min), b = addBusinessDays(from, max);
  return lang === "fr" ? `entre le ${f(a)} et le ${f(b)}` : `between ${f(a)} and ${f(b)}`;
}

// ---------------------------------------------------------------- briques communes
const shell = (pre: string, inner: string) => `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>ROLF</title></head>
<body style="margin:0;padding:0;background:${CREAM}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(pre)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#ffffff;border-radius:10px;overflow:hidden;font-family:${SANS};color:${INK}">
${inner}
</table>
<p style="font-family:${SANS};font-size:11px;color:${GREY};margin:16px 0 0">ROLF · <a href="${SITE}" style="color:${GREY}">maisonrolf.com</a></p>
</td></tr></table></body></html>`;

const header = (title: string, sub = "") => `<tr><td style="background:${GREEN};padding:28px 24px;text-align:center">
<img src="${SITE}/rolf-logo-192.png" width="56" height="56" alt="ROLF" style="display:block;margin:0 auto 10px;border:0">
<div style="font-family:${SERIF};font-size:13px;letter-spacing:6px;color:${GOLD}">ROLF</div>
<div style="font-family:${SERIF};font-size:24px;line-height:1.3;color:#ffffff;margin-top:10px">${title}</div>
${sub ? `<div style="font-size:14px;color:#d8e2df;margin-top:8px;line-height:1.5">${sub}</div>` : ""}
</td></tr>`;

const infoBar = (o: Order, t: typeof T.fr) => `<tr><td style="padding:20px 24px 4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:8px"><tr>
<td style="padding:12px 14px;font-size:13px;color:${GREY}">${t.order}<br><strong style="font-size:15px;color:${INK}">${esc(o.number)}</strong></td>
<td style="padding:12px 14px;font-size:13px;color:${GREY}">${t.placed}<br><strong style="color:${INK}">${esc(o.date)}</strong></td>
<td style="padding:12px 14px;font-size:13px;color:${GREY}">${t.payment}<br><strong style="color:${INK}">${esc(o.payment)}</strong></td>
</tr></table></td></tr>`;

const itemRows = (o: Order, t: typeof T.fr, withLinks: boolean) => o.lines.map((l) => `<tr>
<td width="84" style="padding:14px 0 14px 24px;border-bottom:1px solid ${LINE};vertical-align:top">${l.img ? `<img src="${esc(l.img)}" width="72" height="72" alt="" style="display:block;width:72px;height:72px;object-fit:cover;border-radius:6px;background:${CREAM};border:0">` : ""}</td>
<td style="padding:14px 12px;border-bottom:1px solid ${LINE};vertical-align:top;font-size:14px;line-height:1.45">
${withLinks && l.url ? `<a href="${esc(l.url)}" style="color:${INK};text-decoration:none;font-weight:bold">${esc(l.name)}</a>` : `<strong>${esc(l.name)}</strong>`}
<div style="font-size:12px;color:${GREY};margin-top:3px">${t.ref} ${esc(l.ref || "—")}${l.size ? ` · ${t.size} <strong style="color:${INK}">${esc(l.size)}</strong>` : ""}${l.warranty ? ` · ${t.warranty} ${esc(l.warranty)}` : ""}</div>
<div style="font-size:12px;color:${GREY};margin-top:3px">${t.qty} ${l.qty} × ${esc(eur(l.unit))}</div></td>
<td style="padding:14px 24px 14px 0;border-bottom:1px solid ${LINE};vertical-align:top;text-align:right;font-size:14px;white-space:nowrap"><strong>${esc(eur(l.total))}</strong></td>
</tr>`).join("");

const totals = (o: Order, t: typeof T.fr) => {
  const r = (k: string, v: string, strong = false) => `<tr><td style="padding:4px 0;font-size:${strong ? 16 : 14}px;color:${strong ? INK : GREY}">${strong ? `<strong>${k}</strong>` : k}</td><td style="padding:4px 0;text-align:right;font-size:${strong ? 16 : 14}px;white-space:nowrap">${strong ? `<strong style="color:${GREEN}">${v}</strong>` : v}</td></tr>`;
  return `<tr><td style="padding:14px 24px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${r(t.products, esc(eur(o.products)))}${o.discount ? r(t.discount, "−" + esc(eur(o.discount))) : ""}${r(`${t.shipping}${o.shippingLabel ? ` <span style="font-size:12px">(${esc(o.shippingLabel)})</span>` : ""}`, o.shipping ? esc(eur(o.shipping)) : t.free)}
<tr><td colspan="2" style="border-top:1px solid ${LINE};padding-top:6px"></td></tr>${r(t.total, esc(eur(o.total)), true)}
<tr><td colspan="2" style="padding-top:4px;font-size:11px;color:${GREY}">${t.vat}</td></tr></table></td></tr>`;
};

const addrHtml = (a: Address) => a.lines.length ? `<strong>${esc(a.name)}</strong><br>${a.lines.map(esc).join("<br>")}` : esc(a.name);

// ---------------------------------------------------------------- e-mail client
export function customerMail(o: Order): { subject: string; html: string; text: string } {
  const t = T[o.lang];
  const first = o.ship.name.split(/\s+/)[0] || o.ship.name;
  const trust = t.trust.map((x) => `<td style="padding:10px 6px;text-align:center;font-size:12px;color:${GREEN};font-weight:bold">✓ ${x}</td>`).join("");
  const inner = header(t.hello(esc(first)), t.intro) + infoBar(o, t)
    + `<tr><td style="padding:8px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemRows(o, t, true)}</table></td></tr>`
    + totals(o, t)
    + `<tr><td style="padding:18px 24px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};border-radius:8px"><tr>
<td style="padding:16px;font-size:14px;line-height:1.55;vertical-align:top;width:55%"><div style="font-family:${SERIF};font-size:15px;color:${GREEN};margin-bottom:6px">${t.shipTo}</div>${addrHtml(o.ship)}</td>
${o.delivery ? `<td style="padding:16px;font-size:14px;line-height:1.55;vertical-align:top"><div style="font-family:${SERIF};font-size:15px;color:${GREEN};margin-bottom:6px">${t.delivery}</div>${esc(o.delivery)}</td>` : ""}
</tr></table></td></tr>`
    + `<tr><td style="padding:14px 18px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${LINE};border-bottom:1px solid ${LINE}"><tr>${trust}</tr></table></td></tr>`
    + `<tr><td style="padding:18px 24px 6px;text-align:center"><a href="${SITE}/${o.lang === "fr" ? "" : "en/"}fidelite.html#ordersSection" style="display:inline-block;background:${GREEN};color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 26px;border-radius:6px">${t.account}</a>${o.invoiceUrl ? `<div style="margin-top:12px"><a href="${esc(o.invoiceUrl)}" style="color:${GREEN};font-size:13px;font-weight:bold">${t.invoice}</a>${o.invoice ? ` <span style="font-size:12px;color:${GREY}">· ${esc(o.invoice)}</span>` : ""}</div>` : ""}</td></tr>`
    + `<tr><td style="padding:14px 24px 26px;text-align:center;font-size:13px;color:${GREY};line-height:1.6">${t.help} <a href="mailto:contact@maisonrolf.com" style="color:${GREEN}">contact@maisonrolf.com</a><br><a href="${SITE}/${o.lang === "fr" ? "" : "en/"}cgv.html" style="color:${GREY}">${t.legal}</a></td></tr>`;
  const text = [t.hello(first), t.intro, "", `${t.order} ${o.number} — ${t.placed} ${o.date} — ${t.payment} : ${o.payment}`, "",
    ...o.lines.map((l) => `- ${l.qty} × ${l.name} (${t.ref} ${l.ref}${l.size ? `, ${t.size} ${l.size}` : ""}) : ${eur(l.total)}`), "",
    `${t.products} : ${eur(o.products)}`, ...(o.discount ? [`${t.discount} : -${eur(o.discount)}`] : []),
    `${t.shipping} : ${o.shipping ? eur(o.shipping) : t.free}`, `${t.total} : ${eur(o.total)}`, t.vat, "",
    `${t.shipTo} :`, o.ship.name, ...o.ship.lines, ...(o.delivery ? ["", `${t.delivery} : ${o.delivery}`] : []), "",
    ...(o.invoiceUrl ? [`${t.invoice}${o.invoice ? ` (${o.invoice})` : ""} : ${o.invoiceUrl}`, ""] : []),
    `${t.help} contact@maisonrolf.com`, SITE].join("\n");
  const subject = o.lang === "fr" ? `Votre commande ROLF ${o.number} est confirmée` : `Your ROLF order ${o.number} is confirmed`;
  return { subject, html: shell(t.intro, inner), text };
}

// ---------------------------------------------------------------- bon de commande (boutique → expéditeur)
export function orderSheet(o: Order): { subject: string; html: string; text: string } {
  const t = T.fr;
  const shipBox = `<tr><td style="padding:20px 24px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid ${GREEN};border-radius:8px">
<tr><td style="background:${GREEN};color:#ffffff;padding:8px 14px;font-size:12px;font-weight:bold;letter-spacing:2px">À EXPÉDIER</td></tr>
<tr><td style="padding:14px;font-size:15px;line-height:1.6">${addrHtml(o.ship)}${o.phone ? `<br>Tél. ${esc(o.phone)}` : ""}${o.shippingLabel ? `<div style="font-size:12px;color:${GREY};margin-top:6px">${esc(o.shippingLabel)}${o.delivery ? ` · livraison promise au client ${esc(o.delivery)}` : ""}</div>` : ""}</td></tr></table></td></tr>`;
  const bill = `<tr><td style="padding:16px 24px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="width:50%;vertical-align:top;font-size:13px;line-height:1.55;padding-right:8px"><div style="font-family:${SERIF};font-size:14px;color:${GREEN};margin-bottom:4px">Adresse de livraison</div>${addrHtml(o.ship)}${o.phone ? `<br>${esc(o.phone)}` : ""}</td>
<td style="width:50%;vertical-align:top;font-size:13px;line-height:1.55;padding-left:8px"><div style="font-family:${SERIF};font-size:14px;color:${GREEN};margin-bottom:4px">Adresse de facturation</div>${addrHtml(o.bill)}${o.phone ? `<br>${esc(o.phone)}` : ""}</td>
</tr></table></td></tr>`;
  const inner = header("Bon de commande", `Commande <strong style="color:${GOLD}">${esc(o.number)}</strong>${o.invoice ? ` · Facture <strong style="color:${GOLD}">${esc(o.invoice)}</strong>` : ""}`)
    + infoBar(o, t) + shipBox
    + `<tr><td style="padding:8px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemRows(o, t, false)}</table></td></tr>`
    + totals(o, t) + bill
    + `<tr><td style="padding:14px 24px 22px;font-size:12px;color:${GREY};line-height:1.6;border-top:1px solid ${LINE}">E-mail du client : ${esc(o.email || "—")}<br><a href="${esc(o.stripeUrl)}" style="color:${GREY}">Voir le paiement dans Stripe</a> (réservé à la boutique) · Répondre à cet e-mail écrit au client.</td></tr>`;
  const text = [`ROLF — Bon de commande ${o.number}`, `Passée le ${o.date} — Paiement : ${o.payment}${o.invoice ? ` — Facture ${o.invoice}` : ""}`, "",
    "À EXPÉDIER :", o.ship.name, ...o.ship.lines, ...(o.phone ? [`Tél. ${o.phone}`] : []), "",
    "Référence | Produit | Taille | Prix unitaire | Quantité | Prix total",
    ...o.lines.map((l) => `${l.ref || "—"} | ${l.name} | ${l.size || "—"} | ${eur(l.unit)} | ${l.qty} | ${eur(l.total)}`), "",
    `Produits : ${eur(o.products)}`, ...(o.discount ? [`Réduction : -${eur(o.discount)}`] : []),
    `Livraison${o.shippingLabel ? ` (${o.shippingLabel})` : ""} : ${o.shipping ? eur(o.shipping) : "offerte"}`, `Total payé : ${eur(o.total)}`, t.vat, "",
    "Adresse de facturation :", o.bill.name, ...o.bill.lines, "", `E-mail du client : ${o.email || "—"}`, `Stripe : ${o.stripeUrl}`].join("\n");
  return { subject: `Nouvelle commande ${o.number} — ${eur(o.total)} — ${o.ship.name}`.slice(0, 180), html: shell(`Bon de commande ${o.number}`, inner), text };
}
