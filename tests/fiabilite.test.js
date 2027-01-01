// Fiabilité du serveur Primes : saisies en même temps, renvoi sans doublon, écriture sans effacement, copie et alertes (données fictives).
const test = require('node:test'), assert = require('node:assert');
const google = require('./google-simule.js');

function pret() {
  const g = google('2026-11-20', { 'hr.employee/fields_get': { name: {} } }); g.installer(); g.definirCodes('111111', '222222');
  g.viderCache_();
  g.ecrire_('Salaries', [{ id: '101', nom: 'Salarié Alpha', actif: 'oui' }, { id: '102', nom: 'Salarié Bravo', actif: 'oui' }]);
  const j = { D: g.appel({ action: 'connexion', code: '111111' }).jeton, S: g.appel({ action: 'connexion', code: '222222' }).jeton };
  const fait = (pr) => (action, q = {}) => g.appel({ action, jeton: j[pr], ...q });
  return { g, D: fait('D'), S: fait('S'), type: g.table_('Types')[0].id };
}
const fiche = (type, detail, extra) => ({ evenement: { date: '2026-11-10', type_id: type, detail, jours_defaut: '1', lignes: [{ salarie_id: '101', jours: '1' }], ...extra } });

test('deux personnes enregistrent ensemble : aucune saisie perdue', () => {
  const { g, D, S, type } = pret();
  // La Saisie passe juste avant que la Direction obtienne la main.
  g.verrou.avant = () => assert.ok(S('enregistrerEvenement', fiche(type, 'de la Saisie')).ok);
  assert.ok(D('enregistrerEvenement', fiche(type, 'de la Direction')).ok);
  g.viderCache_(); assert.deepEqual([...g.table_('Evenements').map((e) => e.detail)].sort(), ['de la Direction', 'de la Saisie']);
  assert.equal(g.table_('Lignes').length, 2);
  assert.equal(g.verrou.pris, false, 'verrou rendu'); assert.ok(g.verrou.flush > 0, 'tout est écrit avant de rendre le verrou');
});

test('le verrou est tenu pendant toute l’action, et rendu après une erreur', () => {
  const { g, D, type } = pret(); let tenu = [];
  const lire = g.table_; g.table_ = (n) => { tenu.push(g.verrou.pris); return lire(n); };
  D('enregistrerEvenement', fiche(type, 'x')); assert.ok(tenu.length && tenu.every(Boolean));
  assert.equal(D('enregistrerEvenement', fiche(type, '')).ok, false); assert.equal(g.verrou.pris, false);
});

test('le même enregistrement renvoyé n’est compté qu’une fois ; un autre, identique mais voulu, compte', () => {
  const { g, D, type } = pret(), id = 'mgw3k1-00112233445566778899aabb';
  const a = D('enregistrerEvenement', { ...fiche(type, 'Container'), envoi_id: id }), b = D('enregistrerEvenement', { ...fiche(type, 'Container'), envoi_id: id });
  assert.deepEqual(a, b); g.viderCache_(); assert.equal(g.table_('Evenements').length, 1);
  D('enregistrerEvenement', { ...fiche(type, 'Container'), envoi_id: id + '2' }); g.viderCache_(); assert.equal(g.table_('Evenements').length, 2);
  // Une erreur de saisie ne bloque pas le numéro.
  assert.equal(D('enregistrerEvenement', { ...fiche(type, ''), envoi_id: id + '3' }).ok, false);
  assert.ok(D('enregistrerEvenement', { ...fiche(type, 'corrigé'), envoi_id: id + '3' }).ok);
  const p = D('enregistrerPret', { pret: { salarie_id: '101', date: '2026-11-02', montant: '600', mensualite: '100', debut: '2026-12', motif: '' } }).prets[0];
  const r = { pret_id: p.id, date: '2026-11-05', montant: '50', motif: 'facture', envoi_id: id + '4' };
  D('remboursementDirect', r); D('remboursementDirect', r); g.viderCache_(); assert.equal(g.table_('Remboursements').length, 1);
});

test('écriture : seulement les lignes changées, en une fois, et jamais d’onglet vidé', () => {
  const { g } = pret(), L = (i, m = '') => ({ id: 'L' + i, evenement_id: 'E', salarie_id: '101', jours: '1', remarque: m }), f = g.feuilles.Lignes;
  const ecrire = (l) => { g.viderCache_(); f.ecrits.length = 0; g.ecrire_('Lignes', l); g.viderCache_(); assert.deepEqual([...g.table_('Lignes').map((x) => x.id + x.remarque)], l.map((x) => x.id + x.remarque)); return f.ecrits.map((x) => [...x]); };
  assert.deepEqual(ecrire([L(1), L(2), L(3)]), [[2, 3]]);
  assert.deepEqual(ecrire([L(1), L(2, 'vu'), L(3)]), [[3, 1]]);
  assert.deepEqual(ecrire([L(1), L(2, 'vu'), L(3)]), [], 'rien de changé : rien d’écrit');
  assert.deepEqual(ecrire([L(1), L(3)]), [[3, 2]], 'ligne retirée : la suite remonte');
  assert.deepEqual(ecrire([L(1), L(3), L(4)]), [[4, 1]]);
  f.panne = true; g.viderCache_(); assert.throws(() => g.ecrire_('Lignes', [L(9)])); f.panne = false;
  g.viderCache_(); assert.equal(g.table_('Lignes').length, 3, 'panne pendant l’écriture : les anciennes lignes sont toujours là');
});

test('plus de 1 000 lignes : la grille grandit, rien n’est perdu', () => {
  const { g, D } = pret(); g.viderCache_();
  g.ecrire_('Lignes', Array.from({ length: 1500 }, (_, i) => ({ id: 'L' + i }))); g.viderCache_(); assert.equal(g.table_('Lignes').length, 1500);
  const n = g.table_('Journal').length; for (let i = 0; i < 1010; i++) g.journal_('Direction', 'essai', 'n° ' + i);
  g.viderCache_(); const l = g.table_('Journal'); assert.equal(l.length, n + 1010); assert.equal(D('modifications').lignes[0].detail, 'n° 1009');
});

test('copie du registre avant la première écriture du jour, anciennes copies jetées', () => {
  const { g, D, type } = pret();
  D('journal', { du: '2026-11-01', au: '2026-11-30' }); assert.equal(g.copies.length, 0, 'lire ne copie pas');
  D('enregistrerEvenement', fiche(type, 'a')); D('enregistrerEvenement', fiche(type, 'b'));
  assert.deepEqual(g.copies.map((c) => c.nom), ['EJEM Primes – copie 2026-11-20']);
  assert.deepEqual([...g.copiesAJeter_(['2025-10-02', '2026-01-03', '2026-10-02', '2026-10-20', '2026-11-05', '2026-11-06', '2026-11-20'], '2026-11-20')], ['2025-10-02', '2026-10-20']);
  g.aujourdhui_ = () => '2026-11-21'; g.copieEnPanne = true; assert.ok(D('enregistrerEvenement', fiche(type, 'c')).ok, 'copie ratée : l’enregistrement passe'); assert.equal(g.mails.length, 1);
});

test('alertes : panne et blocage par mail, une fois par heure ; une erreur de saisie n’en envoie pas', () => {
  const { g, D, type } = pret();
  D('enregistrerEvenement', fiche(type, '')); D('inconnue'); assert.equal(g.mails.length, 0);
  g.feuilles.Evenements.panne = true; D('enregistrerEvenement', fiche(type, 'x')); D('enregistrerEvenement', fiche(type, 'x')); g.feuilles.Evenements.panne = false;
  assert.equal(g.mails.length, 1); assert.equal(g.mails[0].to, 'proprietaire@exemple.tn');
  for (let i = 0; i < 5; i++) g.appel({ action: 'connexion', code: '999999' });
  assert.equal(g.mails.length, 2); assert.match(g.mails[1].subject, /accès bloqué/);
});

test('toute action qui écrit est hors de la liste des lectures', () => {
  const { g } = pret(), code = require('fs').readFileSync(__dirname + '/../apps-script/Metier.gs', 'utf8') + require('fs').readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8');
  const a = g.actions_();
  for (const n of g.LECTURES) {
    const nom = a[n][1].name, i = code.indexOf('function ' + nom + '('); if (i < 0) continue;
    assert.doesNotMatch(code.slice(i, code.indexOf('\nfunction ', i)), /\becrire_\(|journal_\(|synchroniserMois_\(/, n);
  }
});
