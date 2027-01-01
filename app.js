/*
 * EJEM Primes – page de l'appli (GitHub Pages).
 * Tout passe par le serveur Apps Script, qui vérifie le code, la session et les droits à chaque appel.
 * La page ne garde rien : pas de données, seulement le jeton de session de l'onglet (effacé à la fermeture).
 */
(() => {
  'use strict';
  const A = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) { } }
  };
  const NOMS_MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  const libMois = (m) => m ? NOMS_MOIS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4) : '';
  const dateFr = (d) => d ? String(d).slice(0, 10).split('-').reverse().join('/') : '';
  /** Les dates du serveur en UTC (« …Z ») sont affichées à l'heure de Tunis. */
  const heureTunis = (d) => /Z$/.test(String(d)) ? new Date(d).toLocaleString('sv-SE', { timeZone: 'Africa/Tunis' }) : String(d ?? '');
  const dateHeure = (d) => { const t = heureTunis(d); return d ? dateFr(t) + ' ' + t.slice(11, 16) : ''; };
  /** Nombre saisi librement : virgule ou point, signe moins typographique accepté. NaN si ce n'est pas un nombre. */
  const nb = (v) => {
    const s = String(v ?? '').replace(/[\s  ]/g, '').replace(/[−–]/g, '-').replace(',', '.');
    if (s === '') return 0;
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
  };
  const r2 = (x) => Math.round(x * 100) / 100, r3 = (x) => Math.round(x * 1000) / 1000;
  const fj = (x) => Number(x || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace('-', '−');
  const ft = (x) => Number(x || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).replace('-', '−');
  const fts = (x) => { const v = Number(x || 0); return v > 0 ? '+' + ft(v) : ft(v); };
  const champ = (x) => x === '' || x == null || Number(x) === 0 ? '' : String(x).replace('.', ',');
  const vide = (x) => (Number(x) ? fj(x) : '<span class="zero">–</span>');

  let jeton = S.get('jeton'), profil = S.get('profil'), base = null, courant = 'journal';
  const D = () => profil === 'Direction';

  /* ---------- Serveur ---------- */

  // Ces actions créent quelque chose : sans réponse, le même enregistrement refait garde le même numéro, et le serveur ne le compte qu'une fois.
  const CREENT = ['enregistrerEvenement', 'enregistrerPret', 'remboursementDirect', 'creerMois', 'enregistrerType', 'enregistrerSalarie'];
  const empreinte = async (t) => crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('') : t.length + '_' + t.slice(0, 200);
  const sansReponse = () => { try { return JSON.parse(S.get('sansReponse')) || {}; } catch (e) { return {}; } };
  async function api(action, q = {}) {
    if (!CREENT.includes(action)) return appeler(action, q);
    const k = await empreinte(action + JSON.stringify(q)), l = sansReponse(), id = l[k] || (Date.now().toString(36) + '-' + [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join(''));
    const noter = (v) => { const x = sansReponse(); if (v) x[k] = v; else delete x[k]; S.set('sansReponse', JSON.stringify(x)); };
    noter(id);
    try { const r = await appeler(action, { ...q, envoi_id: id }); noter(null); return r; }
    catch (e) { if (!e.sansReponse) noter(null); throw e; }
  }
  async function appeler(action, q) {
    if (!window.API_URL) throw new Error('Adresse du serveur absente : la renseigner dans config.js (voir le guide d\'installation)');
    let r;
    // Délai maximum : un appel bloqué chez Google ne doit pas figer l'écran (les PDF peuvent être plus longs).
    const ctl = new AbortController(), minuteur = setTimeout(() => ctl.abort(), action === 'pdf' ? 150000 : 60000);
    try { r = await fetch(window.API_URL, { method: 'POST', body: JSON.stringify({ action, jeton, ...q }), signal: ctl.signal }); }
    catch (e) {
      const suite = CREENT.includes(action) ? ' Appuyez encore une fois sur le même bouton : rien ne sera compté deux fois.' : '';
      throw Object.assign(new Error((e.name === 'AbortError' ? 'Le serveur Google n\'a pas répondu à temps.' : 'Serveur injoignable : vérifiez la connexion Internet.') + (suite || ' Réessayez.')), { sansReponse: true });
    } finally { clearTimeout(minuteur); }
    let j;
    try { j = await r.json(); } catch (e) { throw Object.assign(new Error('Réponse illisible du serveur (' + r.status + ')'), { sansReponse: true }); }
    if (!j.ok) {
      if (j.erreur === 'SESSION') { quitter('Session expirée : entrez à nouveau votre code.'); throw new Error(''); }
      throw new Error(j.erreur);
    }
    return j;
  }
  async function attendre(texte, f) {
    const w = document.createElement('div');
    w.className = 'wait'; w.innerHTML = `<div><span class="spin"></span>${esc(texte)}</div>`;
    document.body.append(w);
    try { return await f(); } finally { w.remove(); }
  }
  function toast(msg, genre = 'ok') {
    if (!msg) return;
    const t = document.createElement('div');
    t.className = 'toast ' + genre; t.setAttribute('role', genre === 'bad' ? 'alert' : 'status'); t.textContent = msg;
    document.body.append(t);
    setTimeout(() => t.remove(), genre === 'bad' ? 7000 : 3500);
  }
  /** Lance une action ; une erreur s'affiche dans un bandeau, sans casser l'écran. */
  const run = (f) => async (...a) => { try { await f(...a); } catch (e) { toast(e.message, 'bad'); } };

  async function telecharger(rapport, params = {}) {
    const r = await attendre('Préparation du PDF…', () => api('pdf', { rapport, ...params }));
    const bin = atob(r.base64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([u8], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url; a.download = r.nom; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('PDF téléchargé : ' + r.nom);
  }

  /* ---------- Session : code demandé une fois, puis à nouveau après 30 min sans activité ---------- */

  let derniere = Date.now();
  ['click', 'keydown', 'touchstart', 'input'].forEach((e) => addEventListener(e, () => { derniere = Date.now(); }, { passive: true, capture: true }));
  setInterval(() => { if (jeton && Date.now() - derniere > 30 * 60000) quitter('Session fermée après 30 minutes sans activité : entrez à nouveau votre code.'); }, 20000);

  function quitter(msg) {
    if (jeton) api('deconnexion').catch(() => { });
    jeton = null; profil = null; base = null; S.set('jeton', null); S.set('profil', null);
    connexion(msg || '');
  }

  function connexion(msg = '') {
    A.innerHTML = `<div class="login">
      <img src="logo.png" alt="EJEM" class="logo-xl">
      <h1>Primes</h1>
      <form id="f" autocomplete="off" novalidate>
        <label for="code" class="mut">Votre code</label>
        <input id="code" class="in code" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="current-password" maxlength="12" required>
        <button class="btn">Entrer</button>
      </form>
      <div class="err" role="alert">${esc(msg)}</div>
      <p class="mut petit">Code oublié : la Direction peut le changer dans Paramètres.</p>
    </div>`;
    const c = document.getElementById('code');
    c.focus();
    document.getElementById('f').onsubmit = async (e) => {
      e.preventDefault();
      const code = c.value.trim();
      if (!/^\d{6,12}$/.test(code)) { connexion('Le code fait 6 à 12 chiffres'); return; }
      try {
        const r = await attendre('Connexion…', () => api('connexion', { code }));
        jeton = r.jeton; profil = r.profil; S.set('jeton', jeton); S.set('profil', profil);
        derniere = Date.now();
        await demarrer();
      } catch (err) { connexion(err.message); }
    };
  }

  async function demarrer() {
    try { base = await attendre('Chargement…', () => api('accueil')); }
    catch (e) { if (jeton) connexion(e.message); return; }
    profil = base.profil; S.set('profil', profil);
    aller('journal');
  }

  /* ---------- Cadre commun ---------- */

  const MENUS = [
    ['journal', 'Journal des primes et des malus', 'Journal'], ['mois', 'Mois', 'Mois'], ['croisee', 'Vue croisée', 'Croisée'],
    ['historique', 'Historique', 'Historique'], ['prets', 'Prêts', 'Prêts', 'D'], ['parametres', 'Paramètres', 'Paramètres', 'D']
  ];
  const ECRANS = {};
  function aller(nom, ...args) { courant = nom; run(ECRANS[nom])(...args); }

  function cadre(titre, actions, corps, sousTitre = '') {
    A.innerHTML = `<header class="top">
        <img src="logo.png" alt="EJEM">
        <div class="marque"><b>EJEM Primes</b><small>${D() ? 'Direction' : 'Saisie'}</small></div>
        <button id="out" class="lien-clair">Se déconnecter</button>
      </header>
      <nav class="nav" aria-label="Menu">${MENUS.filter((m) => !m[3] || D()).map((m) => [m, m[0] === (courant === 'fiche' ? 'journal' : courant)]).map(([m, on]) =>
        `<button data-go="${m[0]}" class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''}><span class="long">${m[1]}</span><span class="court">${m[2]}</span></button>`).join('')}</nav>
      <section class="page">
        <div class="tete"><div><h1>${esc(titre)}</h1>${sousTitre ? `<div class="mut">${sousTitre}</div>` : ''}</div><div class="actions">${actions}</div></div>
        ${corps}
      </section>`;
    document.getElementById('out').onclick = () => quitter('Vous êtes déconnecté.');
    A.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => aller(b.dataset.go); });
    window.scrollTo(0, 0);
  }
  const $ = (s) => A.querySelector(s), $$ = (s) => [...A.querySelectorAll(s)];
  const btnPdf = (id, texte, actif = true) => D() ? `<button class="btn2" id="${id}" ${actif ? '' : 'disabled'}>⤓ ${texte}</button>` : '';
  const optionsSalaries = (sel, tous = 'Tous les salariés') => `<option value="">${tous}</option>` +
    base.salaries.map((s) => `<option value="${esc(s.id)}" ${String(sel) === String(s.id) ? 'selected' : ''}>${esc(s.nom)}</option>`).join('');
  const moisDuJour = () => (base && base.aujourdhui ? base.aujourdhui : new Date().toISOString()).slice(0, 7);
  const pastille = (statut) => `<span class="pill ${statut === 'Validé' ? 'ok' : 'info'}">${esc(statut)}</span>`;
  const typeParId = (id) => base.types.find((t) => t.id === id);

  /** Contrôle des jours (le même que sur le serveur, pour signaler l'erreur avant l'envoi). */
  function ctrlJours(t, v) {
    const x = nb(v);
    if (isNaN(x)) return '« ' + v + ' » n\'est pas un nombre';
    if (t.categorie === 'Malus') { if (!(x < 0)) return 'un malus est négatif (ex. −0,25)'; }
    else if (x < 0) return 'pas de jours négatifs ici';
    if (t.categorie === 'Évaluation' && x === 0) return '';
    const mn = String(t.min ?? '').trim() === '' ? null : nb(t.min), mx = String(t.max ?? '').trim() === '' ? null : nb(t.max);
    if (mn !== null && x < mn - 1e-9) return 'minimum ' + fj(mn) + ' j';
    if (mx !== null && x > mx + 1e-9) return 'maximum ' + fj(mx) + ' j';
    const pas = String(t.pas ?? '').trim() === '' ? 0 : nb(t.pas);
    if (pas > 0 && Math.abs(x / pas - Math.round(x / pas)) > 1e-6) return 'par pas de ' + fj(pas) + ' j';
    return '';
  }

  /* ---------- E2 Journal des primes et des malus ---------- */

  const J = { mois: null, type_id: '', salarie_id: '' };
  ECRANS.journal = async function () {
    J.mois = J.mois || moisDuJour();
    const r = await attendre('Chargement…', () => api('journal', J));
    const types = base.types.filter((t) => t.categorie !== 'Évaluation');
    const liste = r.evenements.length ? `<div class="carte flush"><div class="defile"><table class="tab clic">
        <thead><tr><th>Date</th><th>Type</th><th>Détail</th><th>Salariés</th><th class="n">Jours</th></tr></thead>
        <tbody>${r.evenements.map((e) => `<tr data-id="${esc(e.id)}" tabindex="0">
          <td class="nowrap">${dateFr(e.date)}</td>
          <td><span class="pill ${e.categorie === 'Malus' ? 'bad' : 'neutre'}">${esc(e.type)}</span></td>
          <td>${esc(e.detail)}</td>
          <td><span class="noms" title="${esc(e.noms.join(', '))}">${esc(e.noms.slice(0, 3).join(', '))}${e.nb > 3 ? ' +' + (e.nb - 3) : ''}</span></td>
          <td class="n ${e.total < 0 ? 'neg' : ''}">${fj(e.total)}</td></tr>`).join('')}</tbody></table></div></div>`
      : `<div class="vide"><b>Aucune fiche pour ${esc(libMois(J.mois))}</b><span>Les primes et malus saisis apparaîtront ici.</span></div>`;
    cadre('Journal des primes et des malus',
      `${btnPdf('pdfm', 'PDF du mois')}${btnPdf('pdfs', 'PDF du salarié', !!J.salarie_id)}<button class="btn" id="nouv" ${r.valide ? 'disabled title="Mois validé"' : ''}>＋ Nouvelle fiche</button>`,
      `${r.valide ? '<div class="bandeau">Ce mois est validé : les fiches sont en lecture seule.</div>' : ''}
      <div class="filtres">
        <label>Mois<input type="month" id="fm" value="${J.mois}"></label>
        <label>Type<select id="ft"><option value="">Tous les types</option>${types.map((t) => `<option value="${esc(t.id)}" ${J.type_id === t.id ? 'selected' : ''}>${esc(t.nom)}</option>`).join('')}</select></label>
        <label>Salarié<select id="fs">${optionsSalaries(J.salarie_id)}</select></label>
      </div>${liste}`);
    $('#fm').onchange = (e) => { if (e.target.value) { J.mois = e.target.value; aller('journal'); } };
    $('#ft').onchange = (e) => { J.type_id = e.target.value; aller('journal'); };
    $('#fs').onchange = (e) => { J.salarie_id = e.target.value; aller('journal'); };
    $('#nouv').onclick = () => aller('fiche', null);
    $$('tr[data-id]').forEach((tr) => { tr.onclick = () => aller('fiche', tr.dataset.id); tr.onkeydown = (e) => { if (e.key === 'Enter') tr.click(); }; });
    if (D()) {
      $('#pdfm').onclick = run(() => telecharger('journal', { mois: J.mois }));
      $('#pdfs').onclick = run(() => telecharger('journal', { mois: J.mois, salarie_id: J.salarie_id }));
    }
  };

  /* ---------- E3 Fiche prime ou malus ---------- */

  ECRANS.fiche = async function (id) {
    let e;
    if (id) e = (await attendre('Chargement…', () => api('evenement', { id }))).evenement;
    else {
      const jour = J.mois === moisDuJour() ? base.aujourdhui : J.mois + '-01';
      e = { id: '', date: jour, type_id: '', detail: '', jours_defaut: '', lignes: [], justificatif: '', valide: false };
    }
    e.lignes = e.lignes.map((l) => ({ ...l, jours: champ(l.jours) || (l.jours === 0 ? '0' : '') }));
    let fichier = null, retirer = false;
    const lecture = !!e.valide;
    const types = base.types.filter((t) => t.categorie !== 'Évaluation');

    const dessiner = () => {
      const t = typeParId(e.type_id);
      const pris = new Set(e.lignes.map((l) => String(l.salarie_id)));
      const dispo = base.salaries.filter((s) => !pris.has(String(s.id)));
      const lignes = e.lignes.map((l, i) => {
        const err = t ? ctrlJours(t, l.jours) : '';
        return `<tr>
          <td class="fige">${esc(l.nom)}</td>
          <td class="n"><input class="num ${err ? 'faux' : ''}" data-j="${i}" value="${esc(l.jours)}" inputmode="decimal" aria-label="Jours ${esc(l.nom)}" ${lecture ? 'disabled' : ''}>${err ? `<div class="aide-err">${esc(err)}</div>` : ''}</td>
          <td><input class="txt" data-r="${i}" value="${esc(l.remarque || '')}" placeholder="Remarque" aria-label="Remarque ${esc(l.nom)}" ${lecture ? 'disabled' : ''}></td>
          <td>${lecture ? '' : `<button class="ico" data-x="${i}" aria-label="Retirer ${esc(l.nom)}">✕</button>`}</td></tr>`;
      }).join('');
      const total = e.lignes.reduce((a, l) => a + (nb(l.jours) || 0), 0);
      const justif = fichier ? `Nouveau fichier : ${esc(fichier.nom)}` : e.justificatif && !retirer ? 'Justificatif joint' : 'Aucun justificatif';
      cadre(e.id ? 'Fiche du ' + dateFr(e.date) : 'Nouvelle fiche',
        `<button class="btn2" id="ret">‹ Journal</button>${e.id && !lecture ? '<button class="btn2 rouge" id="sup">Supprimer</button>' : ''}${lecture ? '' : '<button class="btn" id="ok">Enregistrer</button>'}`,
        `${lecture ? '<div class="bandeau">Mois validé : fiche en lecture seule.</div>' : ''}
        <div class="carte"><div class="form">
          <label>Date<input type="date" id="dt" value="${esc(e.date)}" ${lecture ? 'disabled' : ''}></label>
          <label>Type<select id="ty" ${lecture ? 'disabled' : ''}><option value="">Choisir…</option>${types.map((x) => `<option value="${esc(x.id)}" ${x.id === e.type_id ? 'selected' : ''}>${esc(x.nom)}${x.categorie === 'Malus' ? ' (malus)' : ''}</option>`).join('')}${e.type_id && !t ? `<option value="${esc(e.type_id)}" selected>(type désactivé)</option>` : ''}</select></label>
          <label class="large">Détail<input id="de" value="${esc(e.detail)}" placeholder="Ex. 2 containers vrac" ${lecture ? 'disabled' : ''}></label>
          <label>Jours par salarié<input id="jd" class="num" value="${esc(champ(e.jours_defaut))}" inputmode="decimal" ${lecture ? 'disabled' : ''}>${t && t.aide ? `<small class="mut">${esc(t.aide)}</small>` : ''}</label>
          <div class="large justif"><span class="mut">${justif}</span>${lecture ? '' : `<label class="btn2 fichier">Photo ou PDF<input type="file" id="fi" accept="image/*,application/pdf"></label>${e.justificatif && !retirer && !fichier ? '<button class="lien" id="rj">Retirer</button>' : ''}`}</div>
        </div></div>
        <div class="carte flush">
          <div class="carte-tete"><h2>Salariés <span class="mut">(${e.lignes.length})</span></h2>
          ${lecture ? '' : `<div class="actions"><select id="as" aria-label="Ajouter un salarié"><option value="">Ajouter un salarié…</option>${dispo.map((s) => `<option value="${esc(s.id)}">${esc(s.nom)}</option>`).join('')}</select><button class="btn2" id="eq">Toute l'équipe dépôt</button></div>`}</div>
          ${e.lignes.length ? `<div class="defile"><table class="tab"><thead><tr><th>Salarié</th><th class="n">Jours</th><th>Remarque</th><th></th></tr></thead><tbody>${lignes}</tbody>
          <tfoot><tr><td>Total</td><td class="n ${total < 0 ? 'neg' : ''}">${isNaN(total) ? '–' : fj(r2(total))} j</td><td colspan="2"></td></tr></tfoot></table></div>`
          : '<div class="vide petit"><span>Ajoutez les salariés concernés.</span></div>'}
        </div>`);
      $('#ret').onclick = () => aller('journal');
      if (lecture) return;
      $('#dt').onchange = (x) => { e.date = x.target.value; };
      $('#de').oninput = (x) => { e.detail = x.target.value; };
      $('#ty').onchange = (x) => {
        const ancien = e.jours_defaut, nt = typeParId(x.target.value);
        e.type_id = x.target.value;
        if (nt) {
          e.jours_defaut = nt.defaut;
          e.lignes.forEach((l) => { if (l.jours === '' || nb(l.jours) === nb(ancien)) l.jours = champ(nt.defaut); });
        }
        dessiner();
      };
      $('#jd').onchange = (x) => {
        const ancien = e.jours_defaut; e.jours_defaut = x.target.value;
        e.lignes.forEach((l) => { if (l.jours === '' || nb(l.jours) === nb(ancien)) l.jours = x.target.value; });
        dessiner();
      };
      $$('[data-j]').forEach((i) => { i.onchange = () => { e.lignes[+i.dataset.j].jours = i.value; dessiner(); }; });
      $$('[data-r]').forEach((i) => { i.oninput = () => { e.lignes[+i.dataset.r].remarque = i.value; }; });
      $$('[data-x]').forEach((b) => { b.onclick = () => { e.lignes.splice(+b.dataset.x, 1); dessiner(); }; });
      const ajouter = (s) => { if (!e.lignes.some((l) => String(l.salarie_id) === String(s.id))) e.lignes.push({ salarie_id: s.id, nom: s.nom, jours: champ(e.jours_defaut), remarque: '' }); };
      $('#as').onchange = (x) => { const s = base.salaries.find((y) => String(y.id) === x.target.value); if (s) ajouter(s); dessiner(); };
      $('#eq').onclick = () => { base.salaries.filter((s) => s.depot).forEach(ajouter); dessiner(); };
      if ($('#rj')) $('#rj').onclick = () => { retirer = true; dessiner(); };
      $('#fi').onchange = (x) => {
        const f = x.target.files[0];
        if (!f) return;
        if (f.size > 8 * 1024 * 1024) { toast('Justificatif trop lourd (8 Mo maximum)', 'bad'); return; }
        const lr = new FileReader();
        lr.onload = () => { fichier = { nom: f.name, type: f.type || 'application/octet-stream', base64: String(lr.result).split(',')[1] }; dessiner(); };
        lr.readAsDataURL(f);
      };
      if ($('#sup')) $('#sup').onclick = run(async () => {
        if (!confirm('Supprimer cette fiche ? Les jours disparaîtront du mois au prochain calcul.')) return;
        await attendre('Suppression…', () => api('supprimerEvenement', { id: e.id }));
        toast('Fiche supprimée'); aller('journal');
      });
      $('#ok').onclick = run(async () => {
        const t2 = typeParId(e.type_id);
        if (!t2) throw new Error('Choisissez un type');
        if (!String(e.detail).trim()) throw new Error('Indiquez le détail');
        if (!e.lignes.length) throw new Error('Ajoutez au moins un salarié');
        const faux = e.lignes.find((l) => ctrlJours(t2, l.jours));
        if (faux) throw new Error(faux.nom + ' : ' + ctrlJours(t2, faux.jours));
        await attendre('Enregistrement…', () => api('enregistrerEvenement', { evenement: {
          id: e.id, date: e.date, type_id: e.type_id, detail: e.detail, jours_defaut: e.jours_defaut,
          lignes: e.lignes.map((l) => ({ salarie_id: l.salarie_id, jours: l.jours, remarque: l.remarque || '' })),
          fichier, retirerJustificatif: retirer } }));
        J.mois = e.date.slice(0, 7);
        toast('Fiche enregistrée'); aller('journal');
      });
    };
    dessiner();
  };

  /* ---------- E4 / E5 Mois (vue Saisie ou Direction) ---------- */

  const M = { mois: null, sel: new Set(), modifie: false };
  /** Totaux d'une ligne, recalculés à l'écran pendant la saisie (le serveur refait le calcul à l'enregistrement). */
  function totaux(l, gm) {
    let prime = 0, malus = 0;
    Object.keys(l.auto || {}).forEach((g) => { if (gm.includes(g)) malus += Number(l.auto[g]) || 0; else prime += Number(l.auto[g]) || 0; });
    Object.keys(l.evals || {}).forEach((k) => { prime += nb(l.evals[k]) || 0; });
    prime += nb(l.ajust_jours) || 0;
    return { jours_prime: r2(prime), malus: r2(malus), net: r2(prime + malus), prime_brute: r3(nb(l.montant_adj) || 0) };
  }

  ECRANS.mois = async function (m) {
    M.mois = m || M.mois || moisDuJour();
    const [liste, d] = await attendre('Chargement…', () => Promise.all([api('moisListe'), api('mois', { mois: M.mois })]));
    M.modifie = false; M.sel = new Set();
    dessinerMois(liste.mois, d);
  };

  function dessinerMois(liste, d) {
    const choix = `<div class="filtres"><label>Mois<input type="month" id="mm" value="${M.mois}"></label>
      ${liste.length ? `<div class="puces">${liste.slice(0, 6).map((x) => `<button class="puce ${x.mois === M.mois ? 'on' : ''}" data-m="${x.mois}">${esc(x.libelle)} ${x.statut === 'Validé' ? '✓' : ''}</button>`).join('')}</div>` : ''}</div>`;
    const lier = () => {
      $('#mm').onchange = (e) => { if (e.target.value) aller('mois', e.target.value); };
      $$('[data-m]').forEach((b) => { b.onclick = () => aller('mois', b.dataset.m); });
    };
    if (!d.existe) {
      cadre('Mois', '', `${choix}<div class="vide"><b>${esc(d.libelle)} n'a pas encore de fiche</b><span>La fiche reprend les jours du journal ; une seule par mois.</span>
        <button class="btn" id="cree">Créer la fiche de ${esc(d.libelle)}</button></div>`);
      lier();
      $('#cree').onclick = run(async () => { const r = await attendre('Création…', () => api('creerMois', { mois: M.mois })); toast(d.libelle + ' créé'); dessinerMois((await api('moisListe')).mois, r); });
      return;
    }
    const brouillon = d.statut !== 'Validé', dir = D(), gm = d.groupesMalus;
    const ev = d.evaluations, detail = true;
    const cols = [];
    if (dir) cols.push(['sel', '<input type="checkbox" id="tous" aria-label="Tout cocher">']);
    cols.push(['nom', 'Salarié']);
    if (detail) { d.groupes.forEach((g) => cols.push(['g', esc(g), 'n'])); ev.forEach((t) => cols.push(['e', `<span title="${esc(t.nom)}">${esc(t.groupe || t.nom)}</span>`, 'n saisie'])); }
    if (dir) {
      cols.push(['', 'Ajust. j', 'n saisie'], ['', 'Net j', 'n fort'], ['', 'Congés', 'n'],
        ['', 'Commission <small>(indicatif)</small>', 'n indic'], ['', 'Prime brute', 'n saisie'], ['', 'Remb. prêt', 'n saisie'], ['', 'Remarque', 'saisie']);
    } else cols.push(['', 'Congés', 'n']);
    const dis = brouillon ? '' : 'disabled';
    const lignes = d.lignes.map((l, i) => {
      const c = [];
      if (dir) c.push(`<td class="sel"><input type="checkbox" data-sel="${esc(l.salarie_id)}" ${M.sel.has(l.salarie_id) ? 'checked' : ''} aria-label="Choisir ${esc(l.nom)}"></td>`);
      c.push(`<td class="fige ${l.depot ? '' : 'autre'}">${esc(l.nom)}</td>`);
      if (detail) {
        d.groupes.forEach((g) => c.push(`<td class="n ${gm.includes(g) && l.auto[g] ? 'neg' : ''}">${vide(l.auto[g])}</td>`));
        ev.forEach((t) => c.push(`<td class="n"><input class="num" data-ev="${i}" data-t="${esc(t.id)}" value="${esc(champ(l.evals[t.id]))}" inputmode="decimal" aria-label="${esc(t.nom)} ${esc(l.nom)}" ${dis}></td>`));
      }
      if (dir) {
        const t = totaux(l, gm);
        const rb = (l.remboursements || []).map((r, k) => `<div class="rb"><small class="mut">Solde du prêt <b>${ft(r.reste_avant)}</b> · retenue −</small>
            <input class="num" data-rbm="${i}:${k}" value="${esc(champ(r.montant))}" placeholder="0" inputmode="decimal" ${dis} aria-label="Montant retenu sur le prêt de ${esc(l.nom)} (solde ${ft(r.reste_avant)} TND)"></div>`).join('');
        c.push(`<td class="n"><input class="num" data-aj="${i}" value="${esc(champ(l.ajust_jours))}" inputmode="decimal" ${dis} aria-label="Ajustement jours ${esc(l.nom)}"></td>`,
          `<td class="n fort" data-c="ne${i}">${fj(t.net)}</td>`, `<td class="n">${vide(l.conges)}</td>`,
          `<td class="n indic">${l.commission ? ft(l.commission) : '<span class="zero">–</span>'}</td>`,
          `<td class="n"><input class="num large" data-mt="${i}" value="${esc(champ(l.montant_adj))}" inputmode="decimal" ${dis} aria-label="Prime brute ${esc(l.nom)}"></td>`,
          `<td class="rbc">${l.pret_accorde ? `<small class="mut">Accordé ce mois <b>${fts(l.pret_accorde)}</b></small>` : ''}${rb || (l.pret_accorde ? '' : '<span class="zero">–</span>')}</td>`,
          `<td><input class="txt" data-rq="${i}" value="${esc(l.remarque || '')}" ${dis} aria-label="Remarque ${esc(l.nom)}"></td>`);
      } else c.push(`<td class="n">${vide(l.conges)}</td>`);
      return `<tr>${c.join('')}</tr>`;
    }).join('');
    const pied = dir ? (() => {
      const n = cols.length, iNet = cols.findIndex((c) => c[1] === 'Net j');
      const cells = Array(n).fill('<td></td>');
      cells[dir ? 1 : 0] = '<td class="fige">Total</td>';
      cells[iNet] = `<td class="n fort" data-c="tne">${fj(d.totaux.net)}</td>`;
      cells[iNet + 3] = `<td class="n fort" data-c="tpb">${ft(d.totaux.prime_brute)}</td>`;
      cells[iNet + 4] = `<td class="n fort" data-c="trb">${fts(-d.totaux.remb)}</td>`;
      return `<tfoot><tr>${cells.join('')}</tr></tfoot>`;
    })() : '';
    // Bande de synchronisation : journal (relu à chaque ouverture) et Odoo (repris au clic, à jour s'il date d'aujourd'hui).
    const quoi = 'Congés' + (dir ? ' et commissions' : '') + ' Odoo';
    const odooOk = !!d.odoo_le && heureTunis(d.odoo_le).slice(0, 10) === heureTunis(new Date().toISOString()).slice(0, 10);
    const point = (ok, titre, texte) => `<span class="sync-l"><b>${ok ? '✓' : '⚠'} ${esc(titre)}</b> ${esc(texte)}</span>`;
    const sync = !brouillon
      ? `<div class="sync fige-m" role="status"><strong>Mois validé</strong><span class="sync-l">Chiffres figés${d.valide_le ? ' le ' + esc(dateHeure(d.valide_le)) : ''}, plus de synchronisation. Seule la Direction peut le remettre en brouillon.</span></div>`
      : `<div class="sync ${d.journal_le && odooOk ? 'ok' : 'non'}" role="status"><strong>${d.journal_le && odooOk ? 'Synchronisé' : 'Pas entièrement synchronisé'}</strong>
        ${point(!!d.journal_le, 'Journal des primes', d.journal_le ? 'à jour le ' + dateHeure(d.journal_le) : 'à reprendre avec « Calculer le mois »')}
        ${point(odooOk, quoi, (d.odoo_le ? 'repris le ' + dateHeure(d.odoo_le) : 'jamais repris') + (odooOk ? '' : dir ? ', cliquez sur « Reprendre congés et commissions »' : ', à reprendre par la Direction'))}</div>`;
    const actions = [
      brouillon ? '<button class="btn2" id="calc" title="Reprend les jours du journal, sans toucher aux évaluations ni aux montants">↻ Calculer le mois</button>' : '',
      dir && brouillon ? '<button class="btn2" id="odoo">Reprendre congés et commissions</button>' : '',
      dir ? btnPdf('pdfr', 'Récap comptable') + btnPdf('pdff', 'Fiches salariés') : '',
      dir && !brouillon ? '<button class="btn2" id="rouv">Remettre en brouillon</button>' : '',
      dir && brouillon ? '<button class="btn sec" id="val">Valider le mois</button>' : '',
      brouillon ? '<button class="btn" id="ok">Enregistrer</button>' : ''
    ].join('');
    cadre(d.libelle, actions,
      `${choix}
      ${sync}
      <div class="info-ligne">${pastille(d.statut)}
        <span class="legende"><span class="autre">■</span> hors dépôt (bureau, showroom…)</span></div>
      ${d.lignes.length ? `<div class="carte flush"><div class="defile"><table class="tab mois ${dir ? 'dir' : ''}">
        <thead><tr>${cols.map((c) => `<th class="${c[0] === 'nom' ? 'fige' : ''} ${c[2] || ''}">${c[1]}</th>`).join('')}</tr></thead>
        <tbody>${lignes}</tbody>${pied}</table></div></div>`
        : '<div class="vide"><b>Aucun salarié dans ce mois</b><span>Importez les salariés depuis Odoo (Paramètres), puis « Calculer le mois ».</span></div>'}
      ${dir ? '<p class="mut petit">La commission est indicative ; la prime brute se saisit à la main. Les fiches PDF portent sur les salariés cochés, ou tous si aucun n\'est coché.</p>' : ''}`,
      d.lignes.length + ' salariés');
    lier();
    const marquer = () => { M.modifie = true; };
    // Saisies : état local, totaux recalculés à l'écran.
    $$('[data-ev]').forEach((x) => { x.oninput = () => { const l = d.lignes[+x.dataset.ev]; l.evals = { ...l.evals, [x.dataset.t]: x.value }; marquer(); maj(+x.dataset.ev); }; });
    $$('[data-aj]').forEach((x) => { x.oninput = () => { d.lignes[+x.dataset.aj].ajust_jours = x.value; marquer(); maj(+x.dataset.aj); }; });
    $$('[data-mt]').forEach((x) => { x.oninput = () => { d.lignes[+x.dataset.mt].montant_adj = x.value; marquer(); maj(+x.dataset.mt); }; });
    $$('[data-rq]').forEach((x) => { x.oninput = () => { d.lignes[+x.dataset.rq].remarque = x.value; marquer(); }; });
    $$('[data-rbm]').forEach((x) => { x.oninput = () => { const [i, k] = x.dataset.rbm.split(':'); const r = d.lignes[i].remboursements[k]; r.montant = x.value; r.applique = nb(x.value) > 0; marquer(); maj(+i); }; });
    $$('[data-sel]').forEach((x) => { x.onchange = () => { x.checked ? M.sel.add(x.dataset.sel) : M.sel.delete(x.dataset.sel); }; });
    if ($('#tous')) $('#tous').onchange = (e) => { $$('[data-sel]').forEach((x) => { x.checked = e.target.checked; x.onchange(); }); };
    function maj(i) {
      if (!dir) return;
      const l = d.lignes[i], t = totaux(l, gm), set = (k, v) => { const c = $(`[data-c="${k}"]`); if (c) c.innerHTML = v; };
      set('ne' + i, fj(t.net));
      const tt = d.lignes.map((x) => totaux(x, gm));
      set('tne', fj(r2(tt.reduce((a, x) => a + x.net, 0)))); set('tpb', ft(r3(tt.reduce((a, x) => a + x.prime_brute, 0))));
      set('trb', fts(-r3(d.lignes.reduce((a, x) => a + (x.remboursements || []).filter((r) => r.applique).reduce((b, r) => b + (nb(r.montant) || 0), 0), 0))));
    }
    /** Enregistre les saisies de l'écran (évaluations, puis pour la Direction : ajustements, montants, remboursements). */
    async function enregistrer() {
      const types = {}; ev.forEach((t) => { types[t.id] = t; });
      for (const l of d.lignes) {
        for (const k of Object.keys(l.evals || {})) { const err = types[k] ? ctrlJours(types[k], l.evals[k]) : ''; if (err) throw new Error(l.nom + ' · ' + types[k].nom + ' : ' + err); }
        if (dir) {
          if (isNaN(nb(l.ajust_jours))) throw new Error(l.nom + ' : ajustement « ' + l.ajust_jours + ' » invalide');
          if (isNaN(nb(l.montant_adj))) throw new Error(l.nom + ' : montant « ' + l.montant_adj + ' » invalide');
          for (const r of l.remboursements || []) {
            const v = String(r.montant).trim() === '' ? 0 : nb(r.montant);
            if (isNaN(v) || v < 0) throw new Error(l.nom + ' : remboursement « ' + r.montant + ' » invalide');
            if (v > r.reste_avant + 1e-6) throw new Error(l.nom + ' : le remboursement dépasse le reste dû (' + ft(r.reste_avant) + ' TND)');
          }
        }
      }
      let r = await api('enregistrerEvaluations', { mois: d.mois, lignes: d.lignes.map((l) => ({ salarie_id: l.salarie_id, evals: l.evals })) });
      if (dir) {
        r = await api('enregistrerDirection', {
          mois: d.mois,
          lignes: d.lignes.map((l) => ({ salarie_id: l.salarie_id, ajust_jours: l.ajust_jours, montant_adj: l.montant_adj, remarque: l.remarque || '' })),
          remboursements: d.lignes.flatMap((l) => (l.remboursements || []).map((x) => ({ pret_id: x.pret_id, montant: String(x.montant).trim() === '' ? 0 : x.montant })))
        });
      }
      M.modifie = false;
      return r;
    }
    const puis = (texte, action, msg) => run(async () => {
      const r = await attendre(texte, async () => { if (!action) return enregistrer(); if (M.modifie) await enregistrer(); return api(action, { mois: d.mois }); });
      toast(msg); dessinerMois((await api('moisListe')).mois, r);
    });
    if ($('#ok')) $('#ok').onclick = puis('Enregistrement…', null, 'Enregistré');
    if ($('#calc')) $('#calc').onclick = puis('Calcul du mois…', 'calculerMois', 'Mois recalculé depuis le journal');
    if ($('#odoo')) $('#odoo').onclick = puis('Lecture d\'Odoo…', 'reprendreOdoo', 'Congés et commissions repris d\'Odoo');
    if ($('#val')) $('#val').onclick = (e) => {
      if (!confirm('Valider ' + d.libelle + ' ? Tout sera verrouillé et les remboursements de prêt saisis seront retenus.')) return;
      puis('Validation…', 'validerMois', d.libelle + ' validé')(e);
    };
    if ($('#rouv')) $('#rouv').onclick = (e) => {
      if (!confirm('Remettre ' + d.libelle + ' en brouillon ? Les remboursements retenus ce mois seront annulés (le reste dû remonte).')) return;
      puis('Réouverture…', 'rouvrirMois', d.libelle + ' remis en brouillon')(e);
    };
    if ($('#pdfr')) $('#pdfr').onclick = run(async () => { if (M.modifie) await attendre('Enregistrement…', enregistrer); await telecharger('recap', { mois: d.mois }); });
    if ($('#pdff')) $('#pdff').onclick = run(async () => { if (M.modifie) await attendre('Enregistrement…', enregistrer); await telecharger('fiches', { mois: d.mois, salarie_ids: [...M.sel] }); });
  }

  /* ---------- E6 Vue croisée ---------- */

  ECRANS.croisee = async function () {
    M.mois = M.mois || moisDuJour();
    const d = await attendre('Chargement…', () => api('croisee', { mois: M.mois }));
    const corps = !d.existe ? `<div class="vide"><b>${esc(d.libelle)} n'a pas encore de fiche</b><span>Créez-la dans le menu Mois.</span></div>`
      : `<div class="carte flush"><div class="defile"><table class="tab croisee">
        <thead><tr><th class="fige">Type</th>${d.salaries.map((s) => `<th class="n vert"><span>${esc(s)}</span></th>`).join('')}<th class="n">Total</th></tr></thead>
        <tbody>${d.lignes.map((l) => `<tr><td class="fige">${esc(l.nom)}</td>${l.valeurs.map((v) => `<td class="n ${v < 0 ? 'neg' : ''}">${vide(v)}</td>`).join('')}<td class="n fort">${fj(r2(l.valeurs.reduce((a, v) => a + v, 0)))}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td class="fige">Net jours</td>${d.net.map((v) => `<td class="n fort">${fj(v)}</td>`).join('')}<td class="n fort">${fj(r2(d.net.reduce((a, v) => a + v, 0)))}</td></tr></tfoot>
      </table></div></div><p class="mut petit">Jours seulement, sans ajustement de la Direction. Lecture seule.</p>`;
    cadre('Vue croisée', btnPdf('pdfc', 'PDF du mois', d.existe), `<div class="filtres"><label>Mois<input type="month" id="mm" value="${M.mois}"></label></div>${corps}`, esc(d.libelle));
    $('#mm').onchange = (e) => { if (e.target.value) { M.mois = e.target.value; aller('croisee'); } };
    if ($('#pdfc')) $('#pdfc').onclick = run(() => telecharger('croisee', { mois: M.mois }));
  };

  /* ---------- E8 Historique ---------- */

  const H = { du: null, au: null, salarie_id: '' };
  ECRANS.historique = async function () {
    H.au = H.au || moisDuJour(); H.du = H.du || H.au.slice(0, 4) + '-01';
    const d = await attendre('Chargement…', () => api('historique', H));
    const dir = D();
    const colsM = ['Jours prime', 'Malus', 'Net j', 'Congés'].concat(dir ? ['Prime brute', 'Remb. prêt'] : []);
    const cellules = (x) => `<td class="n">${fj(x.jours_prime)}</td><td class="n ${x.malus ? 'neg' : ''}">${vide(x.malus)}</td><td class="n fort">${fj(x.net)}</td><td class="n">${vide(x.conges)}</td>` +
      (dir ? `<td class="n">${ft(x.prime_brute)}</td><td class="n">${Number(x.remb) ? ft(x.remb) : '<span class="zero">–</span>'}</td>` : '');
    const somme = (rows, k) => rows.reduce((a, x) => a + (Number(x[k]) || 0), 0);
    const totalLigne = (rows, lib) => `<tfoot><tr><td class="fige">${lib}</td>${cellules({ jours_prime: r2(somme(rows, 'jours_prime')), malus: r2(somme(rows, 'malus')), net: r2(somme(rows, 'net')), conges: r2(somme(rows, 'conges')), prime_brute: r3(somme(rows, 'prime_brute')), remb: r3(somme(rows, 'remb')) })}</tr></tfoot>`;
    let corps;
    if (!d.mois.length) corps = '<div class="vide"><b>Aucun mois sur cette période</b><span>Élargissez la période.</span></div>';
    else if (!H.salarie_id) {
      corps = `<div class="carte flush"><div class="defile"><table class="tab clic"><thead><tr><th class="fige">Salarié</th>${colsM.map((c) => `<th class="n">${c}</th>`).join('')}</tr></thead>
        <tbody>${d.lignes.map((l) => `<tr data-s="${esc(l.salarie_id)}" tabindex="0"><td class="fige">${esc(l.nom)}</td>${cellules(l)}</tr>`).join('')}</tbody>${totalLigne(d.lignes, 'Total équipe')}</table></div></div>
        <p class="mut petit">${d.mois.length} mois. Touchez un salarié pour son détail mois par mois.</p>`;
    } else {
      corps = `<div class="carte flush"><div class="carte-tete"><h2>Mois par mois</h2></div><div class="defile"><table class="tab"><thead><tr><th class="fige">Mois</th>${colsM.map((c) => `<th class="n">${c}</th>`).join('')}</tr></thead>
        <tbody>${d.detail.map((l) => `<tr><td class="fige">${esc(l.libelle)}</td>${cellules(l)}</tr>`).join('')}</tbody>${totalLigne(d.detail, 'Total')}</table></div></div>
        <div class="carte flush"><div class="carte-tete"><h2>Primes et malus <span class="mut">(${d.evenements.length})</span></h2></div>
        ${d.evenements.length ? `<div class="defile"><table class="tab"><thead><tr><th>Date</th><th>Type</th><th>Détail</th><th class="n">Jours</th><th>Remarque</th></tr></thead>
        <tbody>${d.evenements.map((e) => `<tr><td class="nowrap">${dateFr(e.date)}</td><td>${esc(e.type)}</td><td>${esc(e.detail)}</td><td class="n ${e.jours < 0 ? 'neg' : ''}">${fj(e.jours)}</td><td>${esc(e.remarque)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="vide petit"><span>Aucune fiche sur la période.</span></div>'}</div>`;
    }
    cadre('Historique', btnPdf('pdfh', H.salarie_id ? 'PDF du salarié' : 'PDF de l\'équipe', d.mois.length > 0),
      `<div class="filtres">
        <label>Du<input type="month" id="du" value="${H.du}"></label><label>Au<input type="month" id="au" value="${H.au}"></label>
        <label>Pour<select id="hs">${optionsSalaries(H.salarie_id, 'Toute l\'équipe')}</select></label>
      </div>${corps}`, esc(libMois(H.du) + ' → ' + libMois(H.au)));
    $('#du').onchange = (e) => { if (e.target.value) { H.du = e.target.value; aller('historique'); } };
    $('#au').onchange = (e) => { if (e.target.value) { H.au = e.target.value; aller('historique'); } };
    $('#hs').onchange = (e) => { H.salarie_id = e.target.value; aller('historique'); };
    $$('tr[data-s]').forEach((tr) => { tr.onclick = () => { H.salarie_id = tr.dataset.s; aller('historique'); }; tr.onkeydown = (e) => { if (e.key === 'Enter') tr.click(); }; });
    if ($('#pdfh')) $('#pdfh').onclick = run(() => telecharger('historique', { du: H.du, au: H.au, salarie_id: H.salarie_id }));
  };

  /* ---------- E9 Prêts (Direction) ---------- */

  ECRANS.prets = async function (vue) {
    const d = await attendre('Chargement…', () => api('prets'));
    let edit = null, direct = null;
    const dessiner = () => {
      const fd = direct ? `<div class="carte"><div class="carte-tete"><h2>Remboursement direct · ${esc(direct.pret.nom)}</h2></div><div class="form">
          <p class="mut petit large">Solde actuel du prêt : <b>${ft(direct.pret.reste)} TND</b>. À utiliser pour un remboursement hors paie (espèces, facture prise en charge…). Il compte tout de suite.</p>
          <label>Date<input type="date" id="rdd" value="${esc(direct.date)}"></label>
          <label>Montant (TND)<input id="rdm" class="num" inputmode="decimal" value=""></label>
          <label class="large">Motif<input id="rdo" placeholder="Obligatoire"></label>
          <div class="large actions"><button class="btn2" id="ra">Annuler</button><button class="btn" id="rk">Enregistrer</button></div>
        </div></div>` : '';
      const form = edit ? `<div class="carte"><div class="carte-tete"><h2>${edit.id ? 'Modifier le prêt' : 'Nouveau prêt'}</h2></div><div class="form">
          <label>Salarié<select id="ps" ${edit.id ? 'disabled' : ''}>${optionsSalaries(edit.salarie_id, 'Choisir…')}</select></label>
          <label>Date du prêt<input type="date" id="pd" value="${esc(edit.date)}"></label>
          <label>Montant (TND)<input id="pm" class="num" inputmode="decimal" value="${esc(champ(edit.montant))}"></label>
          <label class="large">Motif<input id="po" value="${esc(edit.motif || '')}" placeholder="Facultatif"></label>
          <p class="mut petit large">Sans intérêts et sans échéancier. Chaque mois, la fiche du mois vous rappelle le solde du prêt et vous saisissez le montant à retenir (rien si vide). Un remboursement hors paie se note avec « Remboursement direct ».</p>
          <div class="large actions"><button class="btn2" id="pa">Annuler</button><button class="btn" id="pk">Enregistrer le prêt</button></div>
        </div></div>` : '';
      cadre('Prêts aux salariés', `${btnPdf('pdfp', 'État des prêts', d.prets.length > 0)}<button class="btn" id="pn">＋ Nouveau prêt</button>`,
        `${form}${fd}
        <div class="kpis"><div><small>Prêté</small><b>${ft(d.totaux.montant)}</b></div><div><small>Remboursé</small><b>${ft(d.totaux.rembourse)}</b></div><div><small>Reste dû</small><b>${ft(d.totaux.reste)}</b></div></div>
        ${d.prets.length ? `<div class="carte flush"><div class="defile"><table class="tab"><thead><tr><th class="fige">Salarié</th><th>Date</th><th class="n">Montant</th><th class="n">Remboursé</th><th class="n">Reste dû</th><th>Statut</th><th></th></tr></thead>
          <tbody>${d.prets.map((p, i) => `<tr><td class="fige">${esc(p.nom)}${p.motif ? `<small class="mut bloc">${esc(p.motif)}</small>` : ''}</td><td class="nowrap">${dateFr(p.date)}</td><td class="n">${ft(p.montant)}</td>
            <td class="n">${ft(p.rembourse)}</td><td class="n fort">${ft(p.reste)}</td><td><span class="pill ${p.statut === 'Soldé' ? 'ok' : 'info'}">${p.statut}</span></td>
            <td class="nowrap">${p.reste > 0 ? `<button class="lien" data-rd="${i}">Remboursement direct</button>` : ''}<button class="lien" data-ech="${i}">Suivi</button><button class="lien" data-mod="${i}">Modifier</button>${p.modifiable ? `<button class="lien rouge" data-sup="${i}">Supprimer</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`
          : '<div class="vide"><b>Aucun prêt</b><span>Les prêts aux salariés, sans intérêts, se gèrent ici.</span></div>'}`, 'Montants en TND');
      $('#pn').onclick = () => { edit = { id: '', salarie_id: '', date: base.aujourdhui, montant: '', motif: '' }; direct = null; dessiner(); };
      if ($('#pdfp')) $('#pdfp').onclick = run(() => telecharger('prets'));
      $$('[data-ech]').forEach((b) => { b.onclick = () => aller('echeancier', d.prets[+b.dataset.ech]); });
      $$('[data-mod]').forEach((b) => { b.onclick = () => { edit = { ...d.prets[+b.dataset.mod] }; direct = null; dessiner(); }; });
      $$('[data-rd]').forEach((b) => { b.onclick = () => { direct = { pret: d.prets[+b.dataset.rd], date: base.aujourdhui, montant: '', motif: '' }; edit = null; dessiner(); }; });
      if (direct) {
        $('#ra').onclick = () => { direct = null; dessiner(); };
        $('#rk').onclick = run(async () => {
          const q = { pret_id: direct.pret.id, date: $('#rdd').value, montant: $('#rdm').value, motif: $('#rdo').value.trim() };
          const m = nb(q.montant);
          if (isNaN(m) || m <= 0) throw new Error('Montant invalide');
          if (m > direct.pret.reste + 1e-6) throw new Error('Le montant dépasse le solde du prêt (' + ft(direct.pret.reste) + ' TND)');
          if (!q.motif) throw new Error('Indiquez le motif (ex. facture remboursée, espèces…)');
          Object.assign(d, await attendre('Enregistrement…', () => api('remboursementDirect', q)));
          direct = null; toast('Remboursement enregistré'); dessiner();
        });
      }
      $$('[data-sup]').forEach((b) => {
        b.onclick = run(async () => {
          const p = d.prets[+b.dataset.sup];
          if (!confirm('Supprimer le prêt de ' + p.nom + ' (' + ft(p.montant) + ' TND) ?')) return;
          Object.assign(d, await attendre('Suppression…', () => api('supprimerPret', { id: p.id }))); toast('Prêt supprimé'); dessiner();
        });
      });
      if (edit) {
        $('#pa').onclick = () => { edit = null; dessiner(); };
        $('#pk').onclick = run(async () => {
          const p = { id: edit.id, salarie_id: edit.id ? edit.salarie_id : $('#ps').value, date: $('#pd').value, montant: $('#pm').value, mensualite: 0, debut: $('#pd').value.slice(0, 7), motif: $('#po').value };
          if (!p.salarie_id) throw new Error('Choisissez un salarié');
          const m = nb(p.montant);
          if (!p.date) throw new Error('Date du prêt obligatoire');
          if (isNaN(m) || m <= 0) throw new Error('Montant invalide');
          Object.assign(d, await attendre('Enregistrement…', () => api('enregistrerPret', { pret: p })));
          edit = null; toast('Prêt enregistré'); dessiner();
        });
      }
    };
    dessiner();
  };

  ECRANS.echeancier = async function (p) {
    courant = 'prets';
    const d = await attendre('Chargement…', () => api('echeancier', { id: p.id }));
    cadre('Suivi du prêt – ' + (d.pret.nom || ''), `<button class="btn2" id="ret">‹ Prêts</button>${btnPdf('pdfe', 'Ce prêt')}${btnPdf('pdfs', 'Tous les prêts du salarié')}`,
      `<div class="kpis"><div><small>Prêté le ${dateFr(d.pret.date)}</small><b>${ft(d.pret.montant)}</b></div><div><small>Solde</small><b>${ft(d.lignes.length ? d.lignes[d.lignes.length - 1].reste : d.pret.montant)}</b></div></div>
      <div class="carte flush"><div class="defile"><table class="tab"><thead><tr><th class="fige">Mois</th><th class="n">Remboursé</th><th>Détail</th><th class="n">Reste dû</th></tr></thead>
      <tbody>${d.lignes.map((l) => `<tr><td class="fige">${esc(l.libelle)}</td><td class="n">${ft(l.retenu)}</td><td>${esc(l.etat)}</td><td class="n fort">${ft(l.reste)}</td></tr>`).join('')}</tbody></table></div></div>
      ${d.directs.length ? `<div class="carte flush"><div class="defile"><table class="tab"><thead><tr><th class="fige">Remboursement direct</th><th class="n">Montant</th><th>Motif</th><th></th></tr></thead>
      <tbody>${d.directs.map((x, i) => `<tr><td class="fige">${dateFr(x.date)}</td><td class="n">${ft(x.montant)}</td><td>${esc(x.motif)}</td><td><button class="lien rouge" data-sd="${i}">Supprimer</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <p class="mut petit">La retenue sur paie ne compte qu'une fois le mois validé. Un remboursement direct compte tout de suite.</p>`, 'Montants en TND');
    $$('[data-sd]').forEach((b) => {
      b.onclick = run(async () => {
        const x = d.directs[+b.dataset.sd];
        if (!confirm('Supprimer le remboursement direct du ' + dateFr(x.date) + ' (' + ft(x.montant) + ' TND) ?')) return;
        await attendre('Suppression…', () => api('supprimerRemboursementDirect', { pret_id: p.id, date: x.date, montant: x.montant }));
        toast('Remboursement supprimé'); aller('echeancier', p);
      });
    });
    $('#ret').onclick = () => aller('prets');
    $('#pdfe').onclick = run(() => telecharger('echeancier', { pret_id: p.id }));
    $('#pdfs').onclick = run(() => telecharger('echeancier', { salarie_id: p.salarie_id }));
  };

  /* ---------- E7 Paramètres (Direction) ---------- */

  const P = { onglet: 'types' };
  ECRANS.parametres = async function () {
    const onglets = [['types', 'Types de prime'], ['salaries', 'Salariés'], ['codes', 'Codes'], ['odoo', 'Odoo'], ['modifs', 'Journal des modifications']];
    const seg = `<div class="seg" role="tablist">${onglets.map((o) => `<button role="tab" data-o="${o[0]}" class="${P.onglet === o[0] ? 'on' : ''}" aria-selected="${P.onglet === o[0]}">${o[1]}</button>`).join('')}</div>`;
    const ouvrir = (corps, actions = '') => {
      cadre('Paramètres', actions, seg + corps);
      $$('[data-o]').forEach((b) => { b.onclick = () => { P.onglet = b.dataset.o; aller('parametres'); }; });
    };
    if (P.onglet === 'types') {
      const d = await attendre('Chargement…', () => api('types'));
      let edit = null;
      const dessiner = () => {
        const f = edit ? `<div class="carte"><div class="carte-tete"><h2>${edit.id ? 'Modifier « ' + esc(edit.nom) + ' »' : 'Nouveau type'}</h2></div><div class="form">
            <label>Nom<input id="tn" value="${esc(edit.nom)}"></label>
            <label>Catégorie<select id="tc">${['Événement', 'Malus', 'Évaluation'].map((c) => `<option ${edit.categorie === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
            <label>Groupe (colonne du mois)<input id="tg" value="${esc(edit.groupe)}" placeholder="Ex. Container"></label>
            <label>Jours par défaut<input id="td" class="num" inputmode="decimal" value="${esc(String(edit.defaut ?? '').replace('.', ','))}"></label>
            <label>Minimum<input id="tmi" class="num" inputmode="decimal" value="${esc(String(edit.min ?? '').replace('.', ','))}"></label>
            <label>Maximum<input id="tma" class="num" inputmode="decimal" value="${esc(String(edit.max ?? '').replace('.', ','))}"></label>
            <label>Pas<input id="tp" class="num" inputmode="decimal" value="${esc(String(edit.pas ?? '').replace('.', ','))}" placeholder="Ex. 0,25"></label>
            <label class="coche"><input type="checkbox" id="ta" ${edit.actif !== 'non' ? 'checked' : ''}><span>Actif</span></label>
            <label class="large">Aide affichée à la saisie<input id="tai" value="${esc(edit.aide || '')}"></label>
            <p class="mut petit large">Un changement vaut pour les nouvelles fiches. Les mois validés ne bougent jamais ; un mois en brouillon se met à jour avec « Calculer le mois ». Chaque changement est inscrit au journal des modifications.</p>
            <div class="large actions"><button class="btn2" id="ta2">Annuler</button><button class="btn" id="tk">Enregistrer</button></div></div></div>` : '';
        ouvrir(`${f}<div class="carte flush"><div class="defile"><table class="tab clic"><thead><tr><th class="fige">Type</th><th>Catégorie</th><th>Groupe</th><th class="n">Défaut</th><th class="n">Min</th><th class="n">Max</th><th class="n">Pas</th><th>État</th></tr></thead>
          <tbody>${d.types.map((t, i) => `<tr data-t="${i}" tabindex="0" class="${t.actif === 'oui' ? '' : 'eteint'}"><td class="fige">${esc(t.nom)}</td><td>${esc(t.categorie)}</td><td>${esc(t.groupe)}</td><td class="n">${esc(champ(t.defaut) || '0')}</td><td class="n">${esc(champ(t.min))}</td><td class="n">${esc(champ(t.max))}</td><td class="n">${esc(champ(t.pas))}</td><td>${t.actif === 'oui' ? '<span class="pill ok">Actif</span>' : '<span class="pill neutre">Inactif</span>'}</td></tr>`).join('')}</tbody></table></div></div>`,
        '<button class="btn" id="tnv">＋ Nouveau type</button>');
        $('#tnv').onclick = () => { edit = { id: '', nom: '', categorie: 'Événement', groupe: '', defaut: '', min: '', max: '', pas: '', actif: 'oui', aide: '' }; dessiner(); };
        $$('tr[data-t]').forEach((tr) => { tr.onclick = () => { edit = { ...d.types[+tr.dataset.t] }; dessiner(); }; tr.onkeydown = (e) => { if (e.key === 'Enter') tr.click(); }; });
        if (edit) {
          $('#ta2').onclick = () => { edit = null; dessiner(); };
          $('#tk').onclick = run(async () => {
            const t = { id: edit.id, nom: $('#tn').value, categorie: $('#tc').value, groupe: $('#tg').value || $('#tn').value, defaut: $('#td').value, min: $('#tmi').value, max: $('#tma').value, pas: $('#tp').value, actif: $('#ta').checked, aide: $('#tai').value };
            const r = await attendre('Enregistrement…', () => api('enregistrerType', { type: t }));
            d.types = r.types; edit = null; base = await api('accueil'); toast('Type enregistré'); dessiner();
          });
        }
      };
      dessiner();
    } else if (P.onglet === 'salaries') {
      const d = await attendre('Chargement…', () => api('salaries'));
      let apercu = null, man = null;
      const dessiner = () => {
        const manuel = man ? `<div class="carte"><div class="carte-tete"><h2>${man.id ? 'Modifier un salarié hors Odoo' : 'Ajouter un salarié hors Odoo'}</h2></div><div class="form">
          <label>Nom<input id="mn" value="${esc(man.nom || '')}"></label>
          <label>Poste<input id="mp" value="${esc(man.poste || '')}" placeholder="Facultatif"></label>
          <label>Date d'embauche<input type="date" id="md" value="${esc(man.date_embauche || '')}"></label>
          <label>N° sécurité sociale<input id="mc" value="${esc(man.cnss || '')}" placeholder="Facultatif"></label>
          <label>N° identification<input id="mi" value="${esc(man.cin || '')}" placeholder="Facultatif"></label>
          <label class="coche"><input type="checkbox" id="ma" ${man.actif !== 'non' ? 'checked' : ''}><span>Actif</span></label>
          <p class="mut petit large">Pour une personne qui n'est pas dans Odoo. Elle apparaît seulement sur votre fiche du mois et le récap comptable (montant, remarque), jamais dans le journal ni chez Houda.</p>
          <div class="large actions"><button class="btn2" id="mx">Annuler</button><button class="btn" id="mk">Enregistrer</button></div></div></div>` : '';
        const ap = apercu ? `<div class="carte"><div class="carte-tete"><h2>Import depuis Odoo : aperçu</h2></div>
          ${!apercu.nouveaux.length && !apercu.changes.length ? '<p>Rien de nouveau : la liste est déjà à jour.</p>' : ''}
          ${apercu.nouveaux.length ? `<h3>Nouveaux salariés (${apercu.nouveaux.length})</h3><ul class="liste">${apercu.nouveaux.map((n) => `<li><b>${esc(n.nom)}</b> <span class="mut">${esc(n.departement)} · ${esc(n.poste)} · embauche ${dateFr(n.date_embauche)}${n.exclu === 'oui' ? ' · exclu du récap par défaut' : ''}</span></li>`).join('')}</ul>` : ''}
          ${apercu.changes.length ? `<h3>Mises à jour (${apercu.changes.length})</h3><ul class="liste">${apercu.changes.map((c) => `<li><b>${esc(c.nom)}</b> <span class="mut">${c.champs.map((x) => esc(x.champ) + ' : ' + esc(x.avant || '–') + ' → ' + esc(x.apres || '–')).join(' ; ')}</span></li>`).join('')}</ul>` : ''}
          <p class="mut petit">Le numéro d'employé Odoo sert de clé : pas de doublon possible. Odoo est seulement lu.</p>
          <div class="actions"><button class="btn2" id="ia">Annuler</button>${apercu.nouveaux.length || apercu.changes.length ? '<button class="btn" id="ik">Confirmer l\'import</button>' : ''}</div></div>` : '';
        ouvrir(`${manuel}${ap}<div class="carte flush"><div class="defile"><table class="tab"><thead><tr><th class="fige">Salarié</th><th>Département</th><th>Poste</th><th>Embauche</th><th>Odoo</th><th>Récap</th></tr></thead>
          <tbody>${d.salaries.map((s, i) => `<tr class="${s.actif === 'oui' ? '' : 'eteint'}"><td class="fige">${esc(s.nom)}</td><td>${esc(s.departement)}${s.departement_id === String(d.depot) ? ' <span class="pill neutre">dépôt</span>' : ''}</td><td>${esc(s.poste)}</td><td class="nowrap">${dateFr(s.date_embauche)}</td><td>${String(s.id).startsWith('M') ? 'Hors Odoo' : ''}${s.actif === 'oui' ? (String(s.id).startsWith('M') ? '' : 'Actif') : (String(s.id).startsWith('M') ? ' · inactif' : 'Archivé')}</td>
            <td class="nowrap"><span class="pill ${s.exclu === 'oui' ? 'neutre' : 'ok'}">${s.exclu === 'oui' ? 'Exclu' : 'Inclus'}</span> <button class="lien" data-ex="${i}">${s.exclu === 'oui' ? 'Réintégrer' : 'Exclure'}</button>${String(s.id).startsWith('M') ? ` <button class="lien" data-ms="${i}">Modifier</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
          ${d.salaries.length ? '' : '<div class="vide"><b>Aucun salarié</b><span>Importez la liste depuis Odoo.</span></div>'}`,
        '<button class="btn2" id="man">＋ Salarié hors Odoo</button><button class="btn" id="imp">Importer depuis Odoo</button>');
        $('#imp').onclick = run(async () => { apercu = await attendre('Lecture d\'Odoo…', () => api('apercuImport')); man = null; dessiner(); });
        $('#man').onclick = () => { man = { id: '', nom: '', poste: '', date_embauche: '', actif: 'oui' }; apercu = null; dessiner(); };
        $$('[data-ms]').forEach((b) => { b.onclick = () => { man = { ...d.salaries[+b.dataset.ms] }; apercu = null; dessiner(); }; });
        if (man) {
          $('#mx').onclick = () => { man = null; dessiner(); };
          $('#mk').onclick = run(async () => {
            const sal = { id: man.id, nom: $('#mn').value.trim(), poste: $('#mp').value.trim(), date_embauche: $('#md').value, cnss: $('#mc').value.trim(), cin: $('#mi').value.trim(), actif: $('#ma').checked ? 'oui' : 'non' };
            if (!sal.nom) throw new Error('Nom obligatoire');
            Object.assign(d, await attendre('Enregistrement…', () => api('enregistrerSalarie', { salarie: sal })));
            base = await api('accueil'); man = null; toast(sal.nom + ' enregistré'); dessiner();
          });
        }
        if (apercu) {
          $('#ia').onclick = () => { apercu = null; dessiner(); };
          if ($('#ik')) $('#ik').onclick = run(async () => {
            const r = await attendre('Import…', () => api('confirmerImport'));
            toast(r.ajoutes + ' ajouté(s), ' + r.maj + ' mis à jour'); apercu = null;
            Object.assign(d, await api('salaries')); base = await api('accueil'); dessiner();
          });
        }
        $$('[data-ex]').forEach((b) => {
          b.onclick = run(async () => {
            const s = d.salaries[+b.dataset.ex];
            Object.assign(d, await attendre('Enregistrement…', () => api('exclure', { id: s.id, exclu: s.exclu !== 'oui' })));
            toast(s.nom + (s.exclu === 'oui' ? ' réintégré' : ' exclu') + ' : « Calculer le mois » met à jour le brouillon'); dessiner();
          });
        });
      };
      dessiner();
    } else if (P.onglet === 'codes') {
      const bloc = (cible, titre, texte) => `<div class="carte"><div class="carte-tete"><h2>${titre}</h2></div><p class="mut petit">${texte}</p><div class="form">
        <label>Nouveau code<input type="password" inputmode="numeric" id="c1${cible}" autocomplete="new-password" maxlength="12"></label>
        <label>Confirmer<input type="password" inputmode="numeric" id="c2${cible}" autocomplete="new-password" maxlength="12"></label>
        <div class="large actions"><button class="btn" data-cc="${cible}">Changer ce code</button></div></div></div>`;
      ouvrir(bloc('Direction', 'Code Direction', 'Votre code : accès complet (montants, prêts, PDF, paramètres).') +
        bloc('Saisie', 'Code Saisie', 'Le code du profil Saisie : journal, évaluations, congés, jours seulement. Aucun montant.') +
        '<p class="mut petit">6 à 12 chiffres, deux codes différents. Les codes sont gardés chiffrés sur le serveur ; personne ne peut les relire, même dans le registre.</p>');
      $$('[data-cc]').forEach((b) => {
        b.onclick = run(async () => {
          const c = b.dataset.cc, a = $('#c1' + c).value.trim(), z = $('#c2' + c).value.trim();
          if (!/^\d{6,12}$/.test(a)) throw new Error('Le code doit faire 6 à 12 chiffres');
          if (a !== z) throw new Error('Les deux saisies ne correspondent pas');
          await attendre('Enregistrement…', () => api('changerCode', { cible: c, code: a }));
          $('#c1' + c).value = ''; $('#c2' + c).value = '';
          toast('Code ' + c + ' changé');
        });
      });
    } else if (P.onglet === 'odoo') {
      let rep = null;
      const dessiner = (msg) => {
        ouvrir(`<div class="carte"><div class="carte-tete"><h2>Connexion Odoo</h2></div>
          <p class="mut petit">L'appli lit Odoo en lecture seule (salariés, congés, commissions) avec la clé API dédiée « Appli primes ». Elle ne peut rien y écrire. L'adresse, la base et la clé se règlent une seule fois dans l'éditeur Apps Script (voir le guide).</p>
          ${msg ? `<div class="bandeau ok">${esc(msg)}</div>` : ''}
          <div class="actions"><button class="btn2" id="ot">Tester la connexion</button></div></div>
          <div class="carte"><div class="carte-tete"><h2>Reprise des primes saisies dans Odoo Studio</h2></div>
          <p class="mut petit">À faire une seule fois, après l'import des salariés et avant de retirer les personnalisations d'Odoo. Relancer la reprise ne crée pas de doublon ; un mois déjà créé dans l'appli n'est pas écrasé.</p>
          ${rep ? `<ul class="liste"><li>${rep.fiches} fiche(s) et ${rep.lignes} ligne(s) dans Odoo</li><li>Mois : ${esc(rep.mois.join(', ') || 'aucun')}</li><li>Déjà repris dans l'appli : ${rep.deja} fiche(s)</li>
            ${rep.inconnus.length ? `<li class="neg">Salariés absents de l'appli (leurs lignes seront ignorées) : ${esc(rep.inconnus.join(', '))}</li>` : ''}</ul>` : ''}
          <div class="actions"><button class="btn2" id="ra">Aperçu de la reprise</button>${rep ? '<button class="btn" id="rk">Confirmer la reprise</button>' : ''}</div></div>`);
        $('#ot').onclick = run(async () => { const r = await attendre('Test…', () => api('testerOdoo')); dessiner(r.message); });
        $('#ra').onclick = run(async () => { rep = await attendre('Lecture d\'Odoo…', () => api('apercuRepriseOdoo')); dessiner(); });
        if ($('#rk')) $('#rk').onclick = run(async () => {
          if (!confirm('Lancer la reprise des primes depuis Odoo ?')) return;
          const r = await attendre('Reprise…', () => api('confirmerRepriseOdoo'));
          rep = null; dessiner(r.fiches + ' fiche(s) reprises ; mois : ' + (r.mois.join(', ') || 'aucun nouveau'));
        });
      };
      dessiner();
    } else {
      const d = await attendre('Chargement…', () => api('modifications'));
      ouvrir(d.lignes.length ? `<div class="carte flush"><div class="defile"><table class="tab"><thead><tr><th>Date</th><th>Profil</th><th>Action</th><th>Détail</th></tr></thead>
        <tbody>${d.lignes.map((l) => `<tr><td class="nowrap">${esc(dateHeure(l.date))}</td><td>${esc(l.profil)}</td><td>${esc(l.action)}</td><td>${esc(l.detail)}</td></tr>`).join('')}</tbody></table></div></div>
        <p class="mut petit">Les 300 dernières actions. Le registre complet est dans l'onglet Journal de la feuille Google.</p>` : '<div class="vide"><b>Aucune modification</b></div>');
    }
  };

  /* ---------- Démarrage ---------- */

  addEventListener('beforeunload', (e) => { if (M.modifie && courant === 'mois') { e.preventDefault(); e.returnValue = ''; } });
  if (jeton) demarrer(); else connexion();
})();
