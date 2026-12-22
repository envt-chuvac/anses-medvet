/* ==========================================================================
 * Widget Grist « Fiche médicament » — base des médicaments vétérinaires (ANSES)
 * Affiche la fiche du médicament sélectionné dans le document, ou choisi avec la
 * recherche (nom, n° AMM, code GTIN ou numéro d'identification).
 * Dépend de commun/js/fiche-core.js et commun/js/fiche-ui.js.
 * ========================================================================== */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { txt, norm, fmtCode } = Fiche;

  let index = [];        // { id, label, n, amm, sub } pour la recherche
  let codes = new Map(); // code GTIN ou numéro d'identification -> numéro de ligne

  const ui = FicheUI.init({
    onMedsLoaded: () => {
      index = ui.state.rows.map((m) => ({
        id: m.id, label: txt(m.Nom_du_medicament), n: norm(m.Nom_du_medicament), amm: norm(m.N_AMM),
        sub: [txt(m.N_AMM), txt(m.Nom_du_titulaire)].filter(Boolean).join(' · '),
      }));
      ui.state.rows.forEach((m) => { if (m.Num_Ident !== null && m.Num_Ident !== undefined && m.Num_Ident !== '') codes.set(fmtCode(m.Num_Ident), m.id); });
      if (ui.state.current) ui.render(ui.state.current);
    },
    onRelLoaded: ({ gtin }) => {
      gtin.forEach((r) => { const id = Fiche.refId(r.N_d_identification); if (id && txt(r.Code_GTIN)) codes.set(fmtCode(r.Code_GTIN), id); });
    },
    emptyText: () => (ui.state.rows.length ? 'Sélectionnez un médicament dans le document ou recherchez-le ci-dessus.' : 'Chargement des fiches…'),
  });
  const { esc } = ui;

  function select(id) {
    ui.setCurrent(id);
    ui.render(id);
    window.scrollTo({ top: 0 });
    ui.moveCursor(id);
  }

  // ---------- Recherche ----------
  let hits = []; let active = -1; let timer = null;
  const results = $('results'); const input = $('q');
  function showResults() {
    if (!hits.length) {
      results.innerHTML = input.value.trim() ? '<div class="list-group-item text-secondary">Aucun résultat</div>' : '';
      results.classList.toggle('d-none', !input.value.trim()); input.setAttribute('aria-expanded', String(!!input.value.trim()));
      return;
    }
    results.innerHTML = hits.map((m, i) => `<div class="list-group-item list-group-item-action ${i === active ? 'active-item' : ''}" role="option" data-i="${i}">
      <div>${Fiche.highlight(m.label, input.value, esc)}</div><div class="small text-secondary mono">${esc(m.sub)}</div></div>`).join('');
    results.classList.remove('d-none'); input.setAttribute('aria-expanded', 'true');
  }
  function closeResults() { results.classList.add('d-none'); input.setAttribute('aria-expanded', 'false'); active = -1; }
  function choose(i) { const m = hits[i]; if (!m) return; closeResults(); input.value = ''; input.blur(); select(m.id); }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { hits = Fiche.search(index, input.value, 30, codes); active = hits.length ? 0 : -1; showResults(); }, 120);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, hits.length - 1); showResults(); results.children[active]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); showResults(); results.children[active]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') closeResults();
  });
  results.addEventListener('mousedown', (e) => { const it = e.target.closest('[data-i]'); if (it) { e.preventDefault(); choose(+it.dataset.i); } });
  // Fermeture différée (laisse passer le clic sur un résultat), annulée si le champ a repris le focus
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) closeResults(); }, 150));
  input.addEventListener('focus', () => { if (input.value.trim()) showResults(); });

})();
