// Tests des fonctions communes (sans DOM) des widgets « Fiche médicament » et « Classeur » (ANSES)
const F = require('../site/commun/js/fiche-core.js');
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Formats
ok(F.fmtDate(Date.UTC(2012, 5, 1) / 1000) === '01/06/2012', 'date');
ok(F.qty(0, 'jour') === '0 jour' && F.qty(28, 'jour') === '28 jours' && F.qty(1.5, 'mg') === '1,5 mg', 'quantités');
ok(F.qty(null, 'mg') === 'mg' && F.qty(2, '') === '2', 'quantité ou unité absente');
ok(F.fmtCode(3605870001453) === '3605870001453', 'code GTIN sans séparateur');
ok(F.refId(12) === 12 && F.refId(['R', 'Medicaments', 12]) === 12, 'référence Grist');

// Regroupements
const ve = [
  { Espece_de_destination: 'Bovins', Voie_d_administration: 'Intramusculaire', Denree: 'lait', Temps_d_attente: 0, Unite: 'jour' },
  { Espece_de_destination: 'Bovins', Voie_d_administration: 'Sous-cutanée', Denree: 'lait', Temps_d_attente: 0, Unite: 'jour' },
  { Espece_de_destination: 'Bovins', Voie_d_administration: 'Intramusculaire', Denree: 'viande et abats', Temps_d_attente: 28, Unite: 'jour' },
  { Espece_de_destination: 'Bovins', Voie_d_administration: 'Sous-cutanée', Denree: 'viande et abats', Temps_d_attente: 14, Unite: 'jour' },
  { Espece_de_destination: 'Chien', Voie_d_administration: 'Orale', Denree: '', Temps_d_attente: null, Unite: '' },
];
const g = F.groupVoies(ve);
ok(g.length === 2 && g[0].espece === 'Bovins' && g[1].espece === 'Chien', 'espèces triées');
ok(g[0].lignes.length === 3, 'une ligne par denrée et temps d\'attente');
ok(g[0].lignes[0].denree === 'lait' && g[0].lignes[0].voies.join() === 'Intramusculaire,Sous-cutanée', 'voies réunies pour un même temps d\'attente');
ok(g[0].lignes[1].temps === 14 && g[0].lignes[2].temps === 28, 'temps d\'attente différents séparés et triés');
const grp = F.groupByRef([{ N: 1 }, { N: ['R', 'Medicaments', 1] }, { N: 2 }, { N: 0 }], 'N');
ok(grp.get(1).length === 2 && grp.get(2).length === 1 && !grp.has(0), 'regroupement par référence');
ok(F.distinct([{ c: 'A' }, { c: 'B' }, { c: 'A' }, { c: '' }], 'c').join() === 'A,B', 'valeurs distinctes');

// Recherche
const meds = [
  { id: 1, label: 'VITAMINE B12 VETOQUINOL', amm: 'FR/V/5403932 4/1992' },
  { id: 2, label: 'CANIXIN L SUSPENSION INJECTABLE', amm: 'FR/V/1234567 1/2000' },
  { id: 3, label: 'B12 COMPLEX', amm: '' },
].map((m) => ({ ...m, n: F.norm(m.label), amm: F.norm(m.amm) }));
ok(F.search(meds, 'vitamine')[0].id === 1, 'recherche par nom');
ok(F.search(meds, 'b12').map((m) => m.id).join() === '3,1', 'nom commençant par la saisie d\'abord');
ok(F.search(meds, 'FR/V/5403932')[0].id === 1, 'recherche par n° AMM');
const codes = [{ code: '3605870001453', kind: 'GTIN', m: meds[0] }, { code: '3605870001460', kind: 'GTIN', m: meds[0] },
  { code: '3597132000001', kind: 'GTIN', m: meds[1] }, { code: '296590', kind: "N° d'identification", m: meds[0] }];
ok(F.codeKey('03605870001453') === '3605870001453' && F.codeKey(3605870001453) === '3605870001453', 'clé de code sans zéros en tête');
ok(F.search(meds, '3605870001453', 30, codes)[0].match === 'GTIN 3605870001453', 'GTIN-13 complet');
ok(F.search(meds, '03605870001453', 30, codes)[0].id === 1, 'GTIN-14 lu par un scanner (zéro en tête)');
ok(F.search(meds, '360587', 30, codes).length === 1, 'début de GTIN, sans doublon');
ok(F.search(meds, '3597', 30, codes)[0].id === 2, 'début de GTIN');
ok(F.search(meds, '296590', 30, codes)[0].match.startsWith("N° d'identification"), 'numéro d\'identification');
ok(F.search(meds, '').length === 0, 'saisie vide');

// Filtres (classeur)
ok(JSON.stringify(F.cellValues(['L', 3605870001453, 3605870001453])) === '["3605870001453"]', 'codes GTIN dédoublonnés en texte');
const rows = [
  { id: 1, Nom_du_titulaire: 'VETOQUINOL', Substances_Actives: ['L', 'Cyanocobalamine'], Codes_GTIN: ['L', 3605870001453] },
  { id: 2, Nom_du_titulaire: 'VIRBAC', Substances_Actives: ['L', 'Cyanocobalamine', 'Thiamine'], Codes_GTIN: ['L'] },
  { id: 3, Nom_du_titulaire: 'VIRBAC', Substances_Actives: ['L'], Codes_GTIN: ['L', 3597132000001] },
];
const ids = (r) => r.map((x) => x.id).join();
ok(ids(F.applyFilters(rows, { Substances_Actives: new Set(['Cyanocobalamine']) })) === '1,2', 'filtre substance (liste)');
ok(ids(F.applyFilters(rows, { Codes_GTIN: new Set(['']) })) === '2', 'aucun code GTIN');
ok(ids(F.applyFilters(rows, { Nom_du_titulaire: new Set(['VIRBAC']), Substances_Actives: new Set(['']) })) === '3', 'filtres combinés');
const fac = F.facet(rows, 'Nom_du_titulaire', { Codes_GTIN: new Set(['3605870001453']) });
ok(fac.find((x) => x.value === 'VIRBAC').count === 0 && fac.find((x) => x.value === 'VETOQUINOL').count === 1, 'comptes selon les autres filtres');
ok(F.matchValues(F.facet(rows, 'Codes_GTIN', {}), '360587').length === 1, 'recherche dans les codes');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
ok(F.highlight('Cyanocobalamine', 'cobal', esc) === 'Cyano<mark>cobal</mark>amine', 'surlignage');
// Lecture de code-barres
const S = require('../site/commun/js/scan.js');
ok(S.gtinFromText('3605870001453') === '3605870001453', 'EAN-13');
ok(S.gtinFromText('03605870001453') === '3605870001453', 'GTIN-14');
ok(S.gtinFromText('(01)03605870001453(17)281231(10)A12') === '3605870001453', 'GS1 lisible');
ok(S.gtinFromText('0103605870001453172812311012345') === '3605870001453', 'GS1 DataMatrix brut');
ok(S.gtinFromText(']d20103605870001453\u001d10LOT1') === '3605870001453', 'GS1 avec préfixe de symbologie et séparateur');
ok(S.gtinFromText('https://exemple.fr') === '', 'pas de GTIN');
console.log(`fiche : ${n} vérifications OK`);
