/**
 * ROLF — export public du Sheet « pricelist trendy » (lecture seule : ce script n'écrit jamais dans le Sheet).
 *
 * Deux façons de l'installer :
 *  A) projet séparé (conseillé si le Sheet a déjà d'autres scripts) : script.google.com → Nouveau projet
 *     → coller ce fichier → remplir SHEET_ID ci-dessous avec l'identifiant du Sheet (dans son adresse,
 *     entre /d/ et /edit) → Enregistrer ;
 *  B) dans le Sheet : Extensions → Apps Script → nouveau fichier → coller (laisser SHEET_ID vide).
 * Puis Déployer → Nouveau déploiement → type « Application Web » :
 *   Exécuter en tant que : Moi        Qui a accès : Tout le monde
 * L'adresse obtenue va dans GitHub, secret SHEET_EXPORT_URL.
 * Après une modification du script : Déployer → Gérer les déploiements → Modifier → Nouvelle version
 * (l'adresse reste la même).
 *
 * Renvoie, pour chaque onglet, les colonnes publiques (référence, EAN, prix public, collection,
 * description, dimensions, tailles…) pour que ROLF ajoute tout seul les nouvelles références.
 * JAMAIS le prix d'achat (PA), les commentaires, les quantités ni les photos. Seule exception : la colonne
 * SORTIE, qui ne contient que le mois de sortie lu dans les commentaires (ex. « DECEMBRE 2026 »),
 * suivi de « EDITION LIMITEE » quand le commentaire l'annonce.
 */
 // L'identifiant du Sheet ne doit JAMAIS être recopié dans le dépôt GitHub : seulement ici, dans Google.
var SHEET_ID = '';

var HIDDEN = /^(PA|PAEUR|PRIXDACHAT|COMMENTAIRES?|QUANTITE|QTY|PHOTO|AVAILABILITY)$/;

function doGet() {
  const tabs = {};
  (SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet()).getSheets().forEach(function (sh) {
    const v = sh.getDataRange().getDisplayValues();
    let h = -1;
    for (let r = 0; r < Math.min(v.length, 20) && h < 0; r++) {
      if (v[r].map(norm_).indexOf('REFERENCE') >= 0) h = r;
    }
    if (h < 0) return;
    const heads = v[h].map(function (name) { return HIDDEN.test(norm_(name)) ? '' : String(name).trim(); });
    const ri = v[h].map(norm_).indexOf('REFERENCE');
    // Mois de sortie des éditions limitées : seulement « MOIS [ANNÉE] » lu dans la colonne Commentaires,
    // jamais le reste du commentaire (colonne SORTIE, lue par scripts/sync_sheet.py)
    const ci = v[h].map(norm_).findIndex(function (n) { return /^COMMENTAIRES?$/.test(n); });
    heads.push('SORTIE');
    const rows = [];
    for (let r = h + 1; r < v.length; r++) {
      const row = v[r];
      // certaines lignes sont décalées d'une colonne : on les remet en place avant de filtrer
      let shift = null;
      [0, 1, -1].some(function (s) { if (isRef_(row[ri + s])) { shift = s; return true; } return false; });
      if (shift === null) continue;
      const out = heads.slice(0, -1).map(function (name, i) { return name ? String(row[i + shift] || '').trim() : ''; });
      out.push(ci >= 0 ? releaseMonth_(row[ci + shift]) : '');
      rows.push(out);
    }
    tabs[sh.getName()] = { headers: heads, rows: rows };
  });
  return ContentService.createTextOutput(JSON.stringify({ updated: new Date().toISOString(), tabs: tabs }))
    .setMimeType(ContentService.MimeType.JSON);
}

function releaseMonth_(s) {
  const t = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const M = '(JANVIER|FEVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOUT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DECEMBRE)';
  // seulement un mois de parution : « NOUVEAUTE … », « EDITION LIMITEE », « SORTIE … », « PARUTION … »,
  // ou un mois seul (« août ») — jamais une date de réassort (« réappro en mars »)
  const about = /NOUVEAUT|LIMITE|SORTIE|PARUTION/.test(t) || new RegExp('^\\W*' + M + '(\\s+20\\d\\d)?\\W*$').test(t);
  const m = about && t.match(new RegExp('\\b' + M + '\\b(\\s+20\\d\\d)?'));
  // « ÉDITION LIMITÉE » dans le commentaire : jamais en ligne avant ce mois, même en stock (accords marques)
  return m ? ((m[1] + (m[2] || '')).trim() + (/LIMITE/.test(t) ? ' EDITION LIMITEE' : '')) : '';
}

function norm_(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
}

function isRef_(s) {
  s = String(s || '').trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9.\-]{3,24}$/.test(s) && /\d/.test(s);
}
