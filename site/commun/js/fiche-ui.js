/* ==========================================================================
 * Partie commune de l'interface des widgets « Fiche médicament » et « Classeur »
 * (base des médicaments vétérinaires ANSES) : sections de la fiche, chargement
 * des tables, thème, liaison avec Grist.
 * Dépend de grist-plugin-api.js et de fiche-core.js.
 *
 * FicheUI.init({ onRecord(id), onMedsLoaded(), onRelLoaded(raw), emptyText() }) renvoie
 * { state, render, status, esc, nf, moveCursor }.
 * Les fiches sont identifiées par leur numéro de ligne dans la table Medicaments.
 * ========================================================================== */
const FicheUI = (() => {
  'use strict';
  const { txt, fmtDate, fmtNum, fmtCode, qty } = Fiche;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dash = '<span class="text-secondary">—</span>';
  const val = (v) => (txt(v) ? esc(txt(v)) : dash);
  const nf = (n) => n.toLocaleString('fr-FR');
  const plural = (n, one, many) => `${nf(n)} ${n > 1 ? many : one}`;
  const MAX_ROWS = 15; // lignes affichées avant « Afficher tout » dans les listes longues

  // Sections de la fiche (identiques dans les deux widgets), insérées dans <div id="fiche">
  const SECTIONS = `
    <div class="card shadow-sm mb-3">
      <div class="card-body">
        <div class="d-flex flex-column flex-md-row gap-2 justify-content-between align-items-md-start">
          <div>
            <h1 class="h4 mb-1" id="denom"></h1>
            <div class="small text-secondary" id="ident"></div>
          </div>
          <a id="lienRcp" class="btn btn-sm btn-primary text-nowrap align-self-start" target="_blank" rel="noopener">
            <i class="bi bi-file-earmark-text me-1"></i>RCP
          </a>
        </div>
        <div id="badges" class="d-flex flex-wrap gap-1 mt-2"></div>
      </div>
    </div>

    <div class="row g-3">
      <div class="col-12 col-lg-6">
        <div class="card shadow-sm h-100">
          <div class="card-header"><i class="bi bi-info-circle me-2"></i>Nature, forme, RCP &amp; AMM</div>
          <div class="card-body"><dl class="row fiche mb-0" id="infos"></dl></div>
        </div>
      </div>
      <div class="col-12 col-lg-6">
        <div class="card shadow-sm h-100">
          <div class="card-header d-flex justify-content-between">
            <span><i class="bi bi-capsule-pill me-2"></i>Substances actives</span>
            <span class="badge text-bg-light border" id="nSa"></span>
          </div>
          <div id="sa"></div>
        </div>
      </div>

      <div class="col-12">
        <div class="card shadow-sm">
          <div class="card-header d-flex justify-content-between">
            <span><i class="bi bi-box-seam me-2"></i>Conditionnement &amp; délivrance</span>
            <span class="badge text-bg-light border" id="nMv"></span>
          </div>
          <div id="mv"></div>
        </div>
      </div>

      <div class="col-12 col-xl-7">
        <div class="card shadow-sm h-100">
          <div class="card-header d-flex justify-content-between">
            <span><i class="bi bi-clock-history me-2"></i>Espèces, voies &amp; temps d'attente</span>
            <span class="badge text-bg-light border" id="nVe"></span>
          </div>
          <div id="ve"></div>
        </div>
      </div>
      <div class="col-12 col-xl-5">
        <div class="card shadow-sm h-100">
          <div class="card-header d-flex justify-content-between">
            <span><i class="bi bi-upc-scan me-2"></i>Codes GTIN</span>
            <span class="badge text-bg-light border" id="nGtin"></span>
          </div>
          <div id="gtin"></div>
        </div>
      </div>
    </div>`;

  let opts = {};
  const state = {
    rows: [],               // fiches de Medicaments, dans l'ordre de la table
    byId: new Map(),        // numéro de ligne -> fiche
    rel: null,              // tables liées indexées par numéro de ligne du médicament
    current: null,          // numéro de ligne affiché
    loading: null,
    expanded: new Set(),    // listes longues dépliées (« Afficher tout »)
  };

  function status(msg) { $('status').textContent = msg || ''; }

  // ---------- Chargement des données ----------
  let lastError = null;
  async function fetchRows(tableId) {
    try { return Fiche.toRows(await grist.docApi.fetchTable(tableId)); } catch (e) { lastError = e; return null; }
  }

  async function loadAll() {
    const t0 = Date.now();
    status('Chargement des médicaments…');
    const meds = await fetchRows('Medicaments');
    if (!meds) {
      // Lire plusieurs tables du document exige l'accès « complet » : l'accès « lecture de table »
      // ne donne que la table du widget, et pas par docApi.fetchTable
      const msg = String((lastError && lastError.message) || lastError || '');
      throw new Error(!msg || /access|acc[eè]s|permission|denied|refus/i.test(msg)
        ? 'le widget n\'a pas accès au document. Dans le panneau du widget, accordez l\'accès « complet ».'
        : `table Medicaments inaccessible (${msg})`);
    }
    if (meds.length && typeof meds[0].manualSort === 'number') meds.sort((a, b) => a.manualSort - b.manualSort);
    state.rows = meds;
    state.byId = new Map(meds.map((m) => [m.id, m]));
    if (opts.onMedsLoaded) opts.onMedsLoaded(); else if (state.current) render(state.current);
    status('Chargement des substances, conditionnements, espèces et codes GTIN…');
    const [sa, mv, ve, gtin] = await Promise.all(
      ['Substances_Actives', 'Modeles_Vente_Cond_Deliv', 'Voies_Especes', 'Codes_GTIN'].map(fetchRows));
    state.rel = {
      sa: Fiche.groupByRef(sa || [], 'Num_Ident'),
      mv: Fiche.groupByRef(mv || [], 'N_d_identification'),
      ve: Fiche.groupByRef(ve || [], 'N_d_identification'),
      gtin: Fiche.groupByRef(gtin || [], 'N_d_identification'),
    };
    if (opts.onRelLoaded) opts.onRelLoaded({ sa: sa || [], mv: mv || [], ve: ve || [], gtin: gtin || [] });
    const missing = [['Substances_Actives', sa], ['Modeles_Vente_Cond_Deliv', mv], ['Voies_Especes', ve], ['Codes_GTIN', gtin]]
      .filter(([, r]) => !r).map(([t]) => t);
    status(`${nf(meds.length)} médicaments chargés en ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} s`
      + (missing.length ? ` · tables inaccessibles : ${missing.join(', ')}` : ''));
    if (state.current) render(state.current);
  }
  function ensureLoaded() {
    if (!state.loading) state.loading = loadAll().catch((e) => { state.loading = null; status('Erreur : ' + (e.message || e)); });
    return state.loading;
  }

  // ---------- Rendu de la fiche ----------
  const etatBadge = (s) => {
    const t = txt(s);
    if (!t) return '';
    const cls = /suspend|retir|abrog/i.test(t) ? 'text-bg-danger' : /exceptionnel/i.test(t) ? 'text-bg-warning'
      : /^enregistrement/i.test(t) ? 'text-bg-info' : 'text-bg-success';
    return `<span class="badge ${cls}">${esc(t)}</span>`;
  };
  const natureBadge = (s) => (txt(s) ? `<span class="badge text-bg-primary">${esc(txt(s))}</span>` : '');
  const wait = '<div class="placeholder-glow p-3"><span class="placeholder col-7"></span> <span class="placeholder col-4"></span></div>';
  const none = (msg) => `<p class="p-3 mb-0 text-secondary">${esc(msg)}</p>`;

  // Liste longue : les MAX_ROWS premières lignes, puis un bouton « Afficher tout »
  function limited(key, rows) {
    const open = state.expanded.has(key) || rows.length <= MAX_ROWS + 3;
    return { shown: open ? rows : rows.slice(0, MAX_ROWS), more: open ? 0 : rows.length - MAX_ROWS };
  }
  const moreButton = (key, more) => (more
    ? `<div class="px-3 py-2 border-top"><button type="button" class="btn btn-sm btn-link p-0 text-decoration-none" data-more="${key}">
        <i class="bi bi-chevron-down me-1"></i>Afficher ${plural(more, 'autre ligne', 'autres lignes')}</button></div>` : '');

  function render(id) {
    const m = state.byId.get(id);
    if (!m) {
      $('fiche').classList.add('d-none'); $('empty').classList.remove('d-none');
      $('emptyText').textContent = opts.emptyText ? opts.emptyText() : (state.rows.length ? '' : 'Chargement des fiches…');
      return;
    }
    $('empty').classList.add('d-none'); $('fiche').classList.remove('d-none');

    // En-tête
    $('denom').textContent = txt(m.Nom_du_medicament);
    $('ident').innerHTML = [txt(m.N_AMM) && `N° AMM <span class="mono">${esc(txt(m.N_AMM))}</span>`,
      m.Num_Ident !== null && m.Num_Ident !== undefined && m.Num_Ident !== '' && `N° d'identification <span class="mono">${esc(fmtCode(m.Num_Ident))}</span>`]
      .filter(Boolean).join(' · ');
    const lien = txt(m.Lien_RCP);
    $('lienRcp').classList.toggle('d-none', !/^https?:\/\//i.test(lien));
    if (lien) $('lienRcp').href = lien;
    $('badges').innerHTML = [natureBadge(m.Nature), etatBadge(m.Etat_AMM)].join('');

    // Nature, forme, RCP & AMM (mêmes champs que la page Grist)
    const infos = [
      ['Nature', val(m.Nature)],
      ['Forme pharmaceutique', val(m.Forme_pharmaceutique)],
      ['Nom du titulaire', val(m.Nom_du_titulaire)],
      ['N° AMM', txt(m.N_AMM) ? `<span class="mono">${esc(txt(m.N_AMM))}</span>` : dash],
      ['Date 1ère AMM', m.Date_1ere_AMM ? `<span class="mono">${esc(fmtDate(m.Date_1ere_AMM))}</span>` : dash],
      ['État AMM', val(m.Etat_AMM)],
      ['Type de procédure', val(m.Type_procedure)],
      ['Mise à jour du RCP', m.MaJ_RCP ? `<span class="mono">${esc(fmtDate(m.MaJ_RCP))}</span>` : dash],
      ['Lien RCP', /^https?:\/\//i.test(lien) ? `<a href="${esc(lien)}" target="_blank" rel="noopener">Résumé des caractéristiques du produit <i class="bi bi-box-arrow-up-right"></i></a>` : dash],
    ];
    $('infos').innerHTML = infos.map(([k, v]) => `<dt class="col-sm-5">${esc(k)}</dt><dd class="col-sm-7">${v}</dd>`).join('');

    const rel = state.rel;
    if (!rel) {
      ['sa', 'mv', 've', 'gtin'].forEach((k) => { $(k).innerHTML = wait; });
      ['nSa', 'nMv', 'nVe', 'nGtin'].forEach((k) => { $(k).textContent = ''; });
      return;
    }

    // Substances actives
    const sa = (rel.sa.get(id) || []).slice().sort(Fiche.byText('Substance_active'));
    $('nSa').textContent = plural(sa.length, 'substance', 'substances');
    $('sa').innerHTML = !sa.length ? none('Aucune substance active déclarée.') : `
      <ul class="list-group list-group-flush">${sa.map((r) => `
        <li class="list-group-item">
          <div class="d-flex justify-content-between gap-2"><span class="fw-medium">${val(r.Substance_active)}</span>
            <span class="text-nowrap mono">${esc(qty(r.Quantite, r.Unite)) || dash}</span></div>
          ${txt(r.Fraction) ? `<div class="small text-secondary"><i class="bi bi-arrow-return-right me-1"></i>${esc(txt(r.Fraction))}
            ${r.Quantite_fraction !== null && r.Quantite_fraction !== undefined ? ` : <span class="mono">${esc(qty(r.Quantite_fraction, r.Unite_fraction))}</span>` : ''}</div>` : ''}
        </li>`).join('')}</ul>`;

    // Conditionnement & délivrance : conditions de délivrance résumées en tête,
    // colonne masquée si elle est identique pour tous les modèles
    const mv = (rel.mv.get(id) || []).slice().sort(Fiche.byText('Modele_destine_a_la_vente'));
    $('nMv').textContent = plural(mv.length, 'modèle', 'modèles');
    if (!mv.length) $('mv').innerHTML = none('Aucun modèle destiné à la vente.');
    else {
      const conds = Fiche.distinct(mv, 'Condition_de_delivrance');
      const condCol = conds.length > 1;
      const { shown, more } = limited('mv', mv);
      $('mv').innerHTML = `
        ${conds.length ? `<div class="px-3 pt-3 pb-2"><div class="small text-secondary mb-1">Condition${conds.length > 1 ? 's' : ''} de délivrance</div>
          <div class="d-flex flex-wrap gap-1">${conds.map((c) => `<span class="badge text-bg-warning text-wrap text-start fw-normal">${esc(c)}</span>`).join('')}</div></div>` : ''}
        <div class="table-responsive d-none d-md-block"><table class="table table-sm table-hover align-middle mb-0">
          <thead><tr><th>Modèle destiné à la vente</th><th class="text-end">Unités</th><th>Présentation</th><th>Conditionnement primaire</th>${condCol ? '<th>Condition de délivrance</th>' : ''}</tr></thead>
          <tbody>${shown.map((r) => `<tr><td>${val(r.Modele_destine_a_la_vente)}</td><td class="text-end mono">${r.Nombre_d_unite !== null && r.Nombre_d_unite !== undefined ? esc(fmtNum(r.Nombre_d_unite)) : dash}</td>
            <td>${val(r.Presentation)}</td><td>${val(r.Conditionnement_primaire)}</td>${condCol ? `<td class="small">${val(r.Condition_de_delivrance)}</td>` : ''}</tr>`).join('')}</tbody>
        </table></div>
        <ul class="list-group list-group-flush d-md-none">${shown.map((r) => `
          <li class="list-group-item"><div class="fw-medium">${val(r.Modele_destine_a_la_vente)}</div>
            <div class="small text-secondary">${[r.Nombre_d_unite !== null && r.Nombre_d_unite !== undefined && plural(r.Nombre_d_unite, 'unité', 'unités'), txt(r.Presentation), txt(r.Conditionnement_primaire)].filter(Boolean).map(esc).join(' · ')}</div>
            ${condCol ? `<div class="small mt-1">${val(r.Condition_de_delivrance)}</div>` : ''}</li>`).join('')}</ul>
        ${moreButton('mv', more)}`;
    }

    // Espèces, voies & temps d'attente
    const ve = rel.ve.get(id) || [];
    const groups = Fiche.groupVoies(ve);
    $('nVe').textContent = plural(groups.length, 'espèce', 'espèces');
    $('ve').innerHTML = !ve.length ? none('Aucune espèce de destination déclarée.') : `
      <ul class="list-group list-group-flush">${groups.map((g) => `
        <li class="list-group-item">
          <div class="fw-semibold mb-1">${esc(g.espece)}</div>
          ${g.lignes.map((l) => `<div class="d-flex flex-wrap gap-2 align-items-baseline small mb-1">
            ${l.denree ? `<span class="badge text-bg-light border">${esc(l.denree)}</span>` : ''}
            ${l.temps !== null || l.unite ? `<span class="fw-medium mono text-nowrap">${esc(qty(l.temps, l.unite))}</span>` : ''}
            <span class="text-secondary">${esc(l.voies.join(', ')) || '—'}</span></div>`).join('')}
        </li>`).join('')}</ul>`;

    // Codes GTIN
    const gtin = (rel.gtin.get(id) || []).slice().sort((a, b) => fmtCode(a.Code_GTIN).localeCompare(fmtCode(b.Code_GTIN)));
    $('nGtin').textContent = plural(gtin.length, 'code', 'codes');
    if (!gtin.length) $('gtin').innerHTML = none('Aucun code GTIN.');
    else {
      const { shown, more } = limited('gtin', gtin);
      $('gtin').innerHTML = `
        <ul class="list-group list-group-flush">${shown.map((r) => `
          <li class="list-group-item d-flex flex-column flex-sm-row gap-sm-3">
            <span class="mono fw-medium text-nowrap">${txt(r.Code_GTIN) ? esc(fmtCode(r.Code_GTIN)) : dash}</span>
            <span class="small text-secondary">${val(r.Modele_destine_a_la_vante)}</span></li>`).join('')}</ul>
        ${moreButton('gtin', more)}`;
    }
  }

  // Déplace le curseur de la table liée (sans effet si le widget n'est pas lié à Medicaments)
  function moveCursor(id) {
    if (state.byId.has(id)) Promise.resolve(grist.setCursorPos({ rowId: id })).catch(() => {});
  }

  function init(options = {}) {
    opts = options;
    $('fiche').innerHTML = SECTIONS;
    const api = { state, render, status, esc, nf, moveCursor, setCurrent };
    // Ouvert hors de Grist : pas de données à lire
    if (window.top === window.self) {
      $('emptyText').textContent = 'Ce widget s\'utilise dans le document Grist « Base des médicaments vétérinaires ANSES » '
        + '(widget personnalisé lié à la table Medicaments, accès complet).';
      return api;
    }
    // « Afficher tout » dans les listes longues
    $('fiche').addEventListener('click', (e) => {
      const b = e.target.closest('[data-more]');
      if (b) { state.expanded.add(b.dataset.more); render(state.current); }
    });
    try {
      grist.onThemeChange && grist.onThemeChange((theme) => {
        document.documentElement.setAttribute('data-bs-theme', theme && theme.appearance === 'dark' ? 'dark' : 'light');
      });
    } catch (e) { /* ancienne version de l'API */ }
    grist.ready({ requiredAccess: 'full', allowSelectBy: true });
    grist.onRecord((rec) => {
      const id = rec && rec.id;
      if (!id || id === state.current) return;
      if (opts.onRecord) opts.onRecord(id); else { setCurrent(id); if (state.rows.length) render(id); }
      ensureLoaded();
    });
    $('btnReload').addEventListener('click', () => {
      state.loading = null; state.rel = null;
      if (state.current) render(state.current);
      ensureLoaded();
    });
    ensureLoaded();
    return api;
  }

  // Change de fiche : les listes longues reviennent repliées
  function setCurrent(id) {
    if (id !== state.current) state.expanded.clear();
    state.current = id;
  }

  return { init };
})();
