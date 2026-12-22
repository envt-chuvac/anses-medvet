/* ==========================================================================
 * Fonctions communes (sans DOM) des widgets « Fiche médicament » et « Classeur »
 * de la base des médicaments vétérinaires (ANSES) : formats, regroupements,
 * recherche de médicaments, filtres. Testables hors navigateur (tests/fiche.test.js).
 * ========================================================================== */
const Fiche = (() => {
  'use strict';

  // ---------- Utilitaires ----------
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const txt = (v) => (v === null || v === undefined ? '' : String(v).trim());

  // Dates Grist (secondes depuis 1970, UTC) -> jj/mm/aaaa
  function fmtDate(v) {
    if (typeof v !== 'number' || !isFinite(v)) return txt(v);
    const d = new Date(v * 1000);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  }
  // Nombres : 0,5 ; 1 000 ; codes (GTIN) sans séparateur de milliers
  const fmtNum = (v) => (typeof v === 'number' ? v.toLocaleString('fr-FR', { maximumFractionDigits: 6 }) : txt(v));
  const fmtCode = (v) => (typeof v === 'number' ? String(Math.round(v)) : txt(v));
  // Quantité et unité : « 1 mg », « 0 jour », « 2 jours »
  function qty(q, unit) {
    const u = txt(unit);
    if (q === null || q === undefined || q === '') return u;
    if (typeof q === 'number' && /^jours?$/i.test(u)) return `${fmtNum(q)} ${q > 1 ? 'jours' : 'jour'}`;
    return u ? `${fmtNum(q)} ${u}` : fmtNum(q);
  }

  // Colonnes d'une table Grist (format colonne) -> tableau d'objets
  function toRows(t) {
    const cols = Object.keys(t).filter((c) => c !== 'id');
    return (t.id || []).map((id, i) => { const o = { id }; cols.forEach((c) => { o[c] = t[c][i]; }); return o; });
  }
  // Référence Grist (numéro de ligne, éventuellement ['R', table, id]) -> numéro de ligne
  const refId = (v) => (Array.isArray(v) ? v[v.length - 1] : v);
  function groupByRef(rows, col) {
    const m = new Map();
    rows.forEach((r) => { const k = refId(r[col]); if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
    return m;
  }
  const byText = (col) => (a, b) => txt(a[col]).localeCompare(txt(b[col]), 'fr', { sensitivity: 'base', numeric: true });

  // Espèces, voies et temps d'attente : regroupés par espèce, puis par denrée et temps d'attente
  // (les voies qui partagent le même temps d'attente sont réunies sur une ligne)
  function groupVoies(rows) {
    const bySpecies = new Map();
    rows.forEach((r) => {
      const e = txt(r.Espece_de_destination) || '—';
      if (!bySpecies.has(e)) bySpecies.set(e, new Map());
      const k = JSON.stringify([txt(r.Denree), r.Temps_d_attente ?? null, txt(r.Unite)]);
      const g = bySpecies.get(e);
      if (!g.has(k)) g.set(k, { denree: txt(r.Denree), temps: r.Temps_d_attente ?? null, unite: txt(r.Unite), voies: [] });
      const v = txt(r.Voie_d_administration);
      if (v && !g.get(k).voies.includes(v)) g.get(k).voies.push(v);
    });
    return [...bySpecies.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'fr', { sensitivity: 'base' }))
      .map(([espece, g]) => ({
        espece,
        lignes: [...g.values()].sort((a, b) => a.denree.localeCompare(b.denree, 'fr') || (a.temps ?? -1) - (b.temps ?? -1)),
      }));
  }

  // Valeurs distinctes d'une colonne (ordre d'apparition), ex. conditions de délivrance
  const distinct = (rows, col) => [...new Set(rows.map((r) => txt(r[col])).filter(Boolean))];

  // ---------- Recherche de médicaments ----------
  // Code en chiffres, sans zéros en tête (un GTIN-14 lu « 03605870001453 » = GTIN-13 « 3605870001453 »)
  const codeKey = (v) => fmtCode(v).replace(/\D/g, '').replace(/^0+(?=\d)/, '');

  // index : [{ n (nom normalisé), amm (n° AMM normalisé), ... }] ; codes : [{ code, kind, m }] (m : élément de index).
  // Saisie de 3 chiffres ou plus (espaces, points et tirets ignorés) : codes égaux, puis codes qui
  // commencent par la saisie ; chaque résultat porte le code trouvé (champ match).
  // Sinon tous les mots doivent figurer dans le nom (ou dans le n° AMM) ;
  // les noms qui commencent par la saisie, puis par le premier mot, d'abord.
  function search(index, q, limit = 30, codes = null) {
    const n = norm(q);
    if (!n) return [];
    const raw = q.replace(/[\s.\-]/g, '');
    if (/^\d{3,14}$/.test(raw) && codes) {
      const digits = raw.length >= 8 ? codeKey(raw) : raw;
      const exact = []; const prefix = []; const seen = new Set();
      for (const c of codes) {
        if (!c.code.startsWith(digits)) continue;
        (c.code === digits ? exact : prefix).push(c);
      }
      prefix.sort((a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code));
      const out = [];
      for (const c of exact.concat(prefix)) {
        if (seen.has(c.m)) continue;
        seen.add(c.m);
        out.push(Object.assign({}, c.m, { match: `${c.kind} ${c.code}` }));
        if (out.length >= limit) break;
      }
      if (out.length) return out;
    }
    const words = n.split(' ');
    const hits = index.filter((m) => words.every((w) => m.n.includes(w)) || (m.amm && words.every((w) => m.amm.includes(w))));
    const rank = (m) => (m.n.startsWith(n) ? 0 : m.n.startsWith(words[0]) ? 1 : (' ' + m.n).includes(' ' + words[0]) ? 2 : 3);
    hits.sort((a, b) => (rank(a) - rank(b)) || a.n.localeCompare(b.n));
    return hits.slice(0, limit);
  }

  // Surligne les mots recherchés (comparaison sans accents ni casse)
  function highlight(label, q, esc) {
    const words = norm(q).split(' ').filter(Boolean);
    const chars = [...label];
    let flat = ''; const map = [];
    chars.forEach((c, i) => { const f = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); for (const x of f) { flat += x; map.push(i); } });
    const marks = new Array(chars.length).fill(false);
    words.forEach((w) => { let i = flat.indexOf(w); while (i >= 0) { for (let j = i; j < i + w.length; j++) marks[map[j]] = true; i = flat.indexOf(w, i + w.length); } });
    let out = ''; let open = false;
    chars.forEach((c, i) => {
      if (marks[i] !== open) { out += open ? '</mark>' : '<mark>'; open = marks[i]; }
      out += esc(c);
    });
    return open ? out + '</mark>' : out;
  }

  // ---------- Filtres (même principe que les filtres épinglés de Grist) ----------
  // Valeurs d'une cellule sous forme de liste de textes : une cellule vide donne [''] ;
  // une colonne liste (ex. Dénomination substance) donne une valeur par élément.
  function cellValues(v) {
    if (Array.isArray(v)) {
      const items = (v[0] === 'L' ? v.slice(1) : v).map((x) => fmtCode(x)).filter((x) => x !== '');
      return items.length ? [...new Set(items)] : [''];
    }
    if (v === true) return ['Oui'];
    if (v === false) return ['Non'];
    return [txt(v)];
  }

  // filters : { colId: Set des valeurs retenues } ; absent ou null = toutes les valeurs.
  // Une fiche est retenue si, pour chaque filtre, l'une de ses valeurs est cochée.
  function matches(row, filters, except = null) {
    for (const [col, set] of Object.entries(filters)) {
      if (!set || col === except) continue;
      if (!cellValues(row[col]).some((v) => set.has(v))) return false;
    }
    return true;
  }
  const applyFilters = (rows, filters, except = null) => rows.filter((r) => matches(r, filters, except));

  // Valeurs distinctes d'une colonne et nombre de fiches pour chacune (avec les autres filtres)
  function facet(rows, col, filters) {
    const all = new Map();
    rows.forEach((r) => cellValues(r[col]).forEach((v) => { if (!all.has(v)) all.set(v, 0); }));
    applyFilters(rows, filters, col).forEach((r) => cellValues(r[col]).forEach((v) => all.set(v, all.get(v) + 1)));
    return [...all.entries()].map(([value, count]) => ({ value, count }))
      .sort((a, b) => (a.value === '' ? -1 : b.value === '' ? 1 : a.value.localeCompare(b.value, 'fr', { sensitivity: 'base' })));
  }

  // Valeurs dont le libellé contient tous les mots saisis (sans accents ni casse)
  function matchValues(values, q) {
    const words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return values;
    return values.filter((x) => { const n = norm(x.value); return words.every((w) => n.includes(w)); });
  }

  return { codeKey, search, highlight, cellValues, matches, applyFilters, facet, matchValues, norm, txt, fmtDate, fmtNum, fmtCode, qty,
    toRows, refId, groupByRef, byText, groupVoies, distinct };
})();
if (typeof module !== 'undefined') module.exports = Fiche;
