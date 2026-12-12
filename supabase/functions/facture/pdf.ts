// ROLF — fabrique la facture PDF (A4) d'une commande, aux couleurs du site.
// Les données viennent de la table factures (figées au paiement) : rien n'est recalculé ici.
// Mentions obligatoires : vendeur (nom, adresse, SIRET, RCS), n° unique, date, client,
// désignation, quantité, prix unitaire, total, « TVA non applicable, art. 293 B du CGI ».
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";

export const SELLER = {
  name: "Florian Gonnet, entrepreneur individuel (EI) — ROLF",
  lines: ["14 rue de la Baleine", "35400 Saint-Malo, France"],
  ids: "SIRET 984 960 229 00016 · RCS Saint-Malo 984 960 229",
  contact: "contact@maisonrolf.com · maisonrolf.com",
};

export type InvoiceLine = { name: string; ref: string; size?: string; qty: number; unit: number; total: number; warranty?: string };
export type InvoiceAddr = { name: string; lines: string[] };
export type InvoiceData = {
  number?: string; date?: string; payment?: string; lines?: InvoiceLine[];
  products?: number; discount?: number; shipping?: number; shippingLabel?: string; total?: number;
  ship?: InvoiceAddr; bill?: InvoiceAddr; email?: string;
};

const GREEN = rgb(0x14 / 255, 0x40 / 255, 0x36 / 255);
const GOLD = rgb(0xc9 / 255, 0xa1 / 255, 0x77 / 255);
const INK = rgb(0.1, 0.1, 0.1);
const GREY = rgb(0.4, 0.4, 0.4);
const LINE = rgb(0.886, 0.886, 0.886);
const CREAM = rgb(0xf5 / 255, 0xf3 / 255, 0xef / 255);

// Les polices standard du PDF ne connaissent que l'alphabet latin (WinAnsi) : le reste est simplifié.
const WIN = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
export function clean(v: unknown, max = 200): string {
  const s = String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/−/g, "-").trim().slice(0, max);
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN.has(ch)) out += ch;
    else {
      const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
      out += [...base].every((b) => b.codePointAt(0)! < 0x7f) && base ? base : "?";
    }
  }
  return out;
}

const eur = (cents: unknown) => {
  const n = Number(cents);
  return (Number.isFinite(n) ? (Math.round(n) / 100).toFixed(2).replace(".", ",") : "0,00") + " €";
};

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (font.widthOfTextAtSize(next, size) <= width) cur = next;
    else { if (cur) out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out.length ? out : [""];
}

export async function invoicePdf(numero: string, d: InvoiceData, issued: Date, logo?: Uint8Array | null): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Facture ${clean(numero, 20)} — ROLF`);
  doc.setAuthor("ROLF");
  doc.setCreator("maisonrolf.com");
  doc.setProducer("maisonrolf.com");
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const W = 595.28, H = 841.89, M = 48;
  let page: PDFPage = doc.addPage([W, H]);
  const txt = (p: PDFPage, s: string, x: number, y: number, size = 9.5, font = sans, color = INK) => p.drawText(clean(s, 400), { x, y, size, font, color });
  const right = (p: PDFPage, s: string, xr: number, y: number, size = 9.5, font = sans, color = INK) =>
    txt(p, s, xr - font.widthOfTextAtSize(clean(s, 400), size), y, size, font, color);

  // ---- bandeau vert
  page.drawRectangle({ x: 0, y: H - 110, width: W, height: 110, color: GREEN });
  let lx = M;
  if (logo) {
    try {
      const img = await doc.embedPng(logo);
      page.drawImage(img, { x: M, y: H - 92, width: 56, height: 56 });
      lx = M + 70;
    } catch { /* pas de logo : texte seul */ }
  }
  txt(page, "R O L F", lx, H - 60, 20, serif, GOLD);
  txt(page, "Montres & bijoux de marque", lx, H - 78, 9, sans, rgb(0.85, 0.89, 0.87));
  right(page, "FACTURE", W - M, H - 58, 22, serif, rgb(1, 1, 1));
  right(page, `N° ${numero}`, W - M, H - 78, 10.5, bold, GOLD);

  // ---- vendeur (gauche) et références (droite)
  let y = H - 140;
  txt(page, SELLER.name, M, y, 9.5, bold);
  [...SELLER.lines, SELLER.ids, SELLER.contact].forEach((l, i) => txt(page, l, M, y - 13 * (i + 1), 9, sans, GREY));
  const dateFr = issued.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" });
  const refs: [string, string][] = [
    ["Date de facture", dateFr], ["Commande", clean(d.number, 40) || "—"],
    ["Paiement", `${clean(d.payment, 40) || "Carte bancaire"} — payée`], ["Date de vente", clean(d.date, 60) || dateFr],
  ];
  refs.forEach(([k, v], i) => { right(page, v, W - M, y - 13 * i, 9.5, bold); right(page, k + " :", W - M - bold.widthOfTextAtSize(clean(v, 400), 9.5) - 5, y - 13 * i, 9, sans, GREY); });

  // ---- adresses
  y -= 92;
  const colW = (W - 2 * M - 16) / 2;
  const box = (x: number, title: string, a?: InvoiceAddr, extra?: string) => {
    const lines = [clean(a?.name, 120), ...(a?.lines ?? []).map((l) => clean(l, 120)), ...(extra ? [extra] : [])].filter(Boolean);
    const h = 28 + 13 * lines.length;
    page.drawRectangle({ x, y: y - h + 14, width: colW, height: h, color: CREAM });
    txt(page, title, x + 12, y, 11, serif, GREEN);
    lines.forEach((l, i) => txt(page, l, x + 12, y - 16 - 13 * i, 9.5, i === 0 ? bold : sans));
    return h;
  };
  const h1 = box(M, "Facturé à", d.bill ?? d.ship, clean(d.email, 120));
  const h2 = box(M + colW + 16, "Livré à", d.ship ?? d.bill);
  y -= Math.max(h1, h2) + 14;

  // ---- tableau des articles
  const cols = { ref: M, name: M + 92, qty: W - M - 170, unit: W - M - 80, total: W - M };
  const head = (p: PDFPage, yy: number) => {
    p.drawRectangle({ x: M, y: yy - 6, width: W - 2 * M, height: 20, color: GREEN });
    txt(p, "Référence", cols.ref + 6, yy, 8.5, bold, rgb(1, 1, 1));
    txt(p, "Désignation", cols.name, yy, 8.5, bold, rgb(1, 1, 1));
    right(p, "Qté", cols.qty + 18, yy, 8.5, bold, rgb(1, 1, 1));
    right(p, "Prix unitaire", cols.unit, yy, 8.5, bold, rgb(1, 1, 1));
    right(p, "Total", cols.total - 6, yy, 8.5, bold, rgb(1, 1, 1));
  };
  head(page, y);
  y -= 24;
  const nameW = cols.qty - cols.name - 30;
  for (const l of (d.lines ?? []).slice(0, 100)) {
    const sub = [l.size ? `Taille ${clean(l.size, 20)}` : "", l.warranty ? `Garantie ${clean(l.warranty, 20)}` : ""].filter(Boolean).join(" · ");
    const nameLines = wrap(clean(l.name, 200), sans, 9.5, nameW);
    const rowH = 13 * nameLines.length + (sub ? 12 : 0) + 10;
    if (y - rowH < 150) { page = doc.addPage([W, H]); y = H - M; head(page, y); y -= 24; }
    txt(page, clean(l.ref, 40) || "—", cols.ref + 6, y, 9, sans, GREY);
    nameLines.forEach((n, i) => txt(page, n, cols.name, y - 13 * i, 9.5));
    if (sub) txt(page, sub, cols.name, y - 13 * nameLines.length, 8, sans, GREY);
    right(page, String(Number(l.qty) || 1), cols.qty + 18, y, 9.5);
    right(page, eur(l.unit), cols.unit, y, 9.5);
    right(page, eur(l.total), cols.total - 6, y, 9.5, bold);
    y -= rowH;
    page.drawLine({ start: { x: M, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.6, color: LINE });
    y -= 12;
  }

  // ---- totaux
  y -= 4;
  const tx = W - M - 220;
  const tot = (k: string, v: string, strong = false) => {
    txt(page, k, tx, y, strong ? 11 : 9.5, strong ? bold : sans, strong ? INK : GREY);
    right(page, v, W - M - 6, y, strong ? 11 : 9.5, strong ? bold : sans, strong ? GREEN : INK);
    y -= strong ? 18 : 14;
  };
  tot("Sous-total articles", eur(d.products));
  if (Number(d.discount)) tot("Réduction", "-" + eur(d.discount));
  const sl = clean(d.shippingLabel, 40);
  tot(/^livraison/i.test(sl) ? sl : `Livraison${sl ? ` (${sl})` : ""}`.slice(0, 60), Number(d.shipping) ? eur(d.shipping) : "Offerte");
  page.drawLine({ start: { x: tx, y: y + 8 }, end: { x: W - M, y: y + 8 }, thickness: 0.8, color: LINE });
  y -= 4;
  tot("Total payé", eur(d.total), true);
  txt(page, "TVA non applicable, art. 293 B du CGI", tx, y, 8.5, sans, GREY);
  y -= 26;

  // ---- cachet « acquittée »
  page.drawRectangle({ x: M, y: y - 4, width: 150, height: 24, borderColor: GREEN, borderWidth: 1.2 });
  txt(page, "FACTURE ACQUITTÉE", M + 14, y + 4, 9.5, bold, GREEN);

  // ---- pied de page (toutes les pages)
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 62 }, end: { x: W - M, y: 62 }, thickness: 0.6, color: LINE });
    const foot = "Garantie fabricant indiquée pour chaque article. Retours sous 30 jours : maisonrolf.com/retours.html";
    txt(p, foot, M, 48, 7.5, sans, GREY);
    txt(p, `${SELLER.name} · ${SELLER.lines.join(", ")} · ${SELLER.ids}`, M, 36, 7, sans, GREY);
    right(p, `Page ${i + 1}/${pages.length}`, W - M, 24, 7, sans, GREY);
  });
  return await doc.save();
}
