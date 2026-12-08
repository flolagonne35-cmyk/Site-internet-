/**
 * ROLF — export public du Sheet « pricelist trendy ».
 *
 * À coller dans le Sheet : Extensions → Apps Script → remplacer tout → Enregistrer,
 * puis Déployer → Nouveau déploiement → type « Application Web » :
 *   Exécuter en tant que : Moi        Qui a accès : Tout le monde
 *
 * Renvoie UNIQUEMENT la référence, l'EAN et le prix public (PP) de chaque onglet.
 * Jamais le prix d'achat (PA) ni les commentaires : le Sheet reste privé (« Limité »).
 */
function doGet() {
  const tabs = {};
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function (sh) {
    const v = sh.getDataRange().getDisplayValues();
    let h = -1, ri = -1, ei = -1, pi = -1;
    for (let r = 0; r < Math.min(v.length, 20) && h < 0; r++) {
      const n = v[r].map(norm_);
      ri = n.indexOf('REFERENCE');
      if (ri >= 0) { h = r; ei = n.indexOf('EAN'); pi = n.indexOf('PP'); }
    }
    if (h < 0) return;
    const rows = [];
    for (let r = h + 1; r < v.length; r++) {
      const row = v[r];
      // certaines lignes sont décalées d'une colonne : on cherche la référence autour
      let shift = null;
      [0, 1, -1].some(function (s) { if (isRef_(row[ri + s])) { shift = s; return true; } return false; });
      if (shift === null) continue;
      rows.push([
        String(row[ri + shift]).trim(),
        ei >= 0 ? String(row[ei + shift] || '').trim() : '',
        pi >= 0 ? String(row[pi + shift] || '').trim() : ''
      ]);
    }
    tabs[sh.getName()] = rows;
  });
  return ContentService.createTextOutput(JSON.stringify({ updated: new Date().toISOString(), tabs: tabs }))
    .setMimeType(ContentService.MimeType.JSON);
}

function norm_(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
}

function isRef_(s) {
  s = String(s || '').trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9.\-]{3,24}$/.test(s) && /\d/.test(s);
}
