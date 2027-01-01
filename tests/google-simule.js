// Services Google simulés en mémoire (Sheets, Drive, Cache, Odoo…) pour tester le serveur Primes sans compte Google.
// Données fictives uniquement.
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

const FICHIERS = ['Logique.gs', 'Code.gs', 'Odoo.gs', 'Metier.gs', 'Pdf.gs', 'Logo.gs'];

function google(aujourdhui, odoo) {
  const feuilles = {}, props = {}, cache = {}, fichiers = {}, appelsOdoo = [];
  const feuille = (nom) => {
    const d = [];
    const f = {
      d, max: 1000, ecrits: [], getName: () => nom, insertRowsAfter: (r, n) => { f.max += n; },
      getDataRange: () => ({ getValues: () => d.map((l) => l.slice()) }),
      getLastRow: () => d.length, getMaxRows: () => f.max, setFrozenRows() {},
      getRange: (r, c, nr = 1, nc = 1) => {
        if (r + nr - 1 > f.max) throw Object.assign(new Error('Les coordonnées de la plage sont en dehors des dimensions de la feuille.'), { name: 'Exception' });
        const g = {
          setValues: (vals) => { if (f.panne) throw Object.assign(new Error('Service Spreadsheets en échec'), { name: 'Exception' }); f.ecrits.push([r, nr]); vals.forEach((l, i) => l.forEach((v, j) => { while (d.length < r + i) d.push([]); d[r + i - 1][c + j - 1] = String(v); })); return g; },
          setNumberFormat: () => g, setFontWeight: () => g,
          clearContent: () => { for (let i = r - 1; i < Math.min(d.length, r - 1 + nr); i++) for (let j = c - 1; j < c - 1 + nc; j++) d[i][j] = ''; return g; }
        };
        return g;
      }
    };
    return f;
  };
  const ss = {
    getId: () => 'SS', getUrl: () => 'https://sheet', setSpreadsheetTimeZone() {},
    getSheetByName: (n) => feuilles[n], insertSheet: (n) => (feuilles[n] = feuille(n)),
    getSheets: () => Object.values(feuilles), deleteSheet() {}
  };
  const dossier = { getId: () => 'D', createFile: (b) => { const id = 'F' + Object.keys(fichiers).length; fichiers[id] = b; return { getId: () => id }; } };
  const verrou = { pris: false, flush: 0, prises: 0, avant: null }, mails = [], copies = [];
  const copie = (n) => ({ nom: n, corbeille: false });
  Object.assign(dossier, { getFiles: () => { const l = copies.filter((x) => !x.corbeille); let i = 0; return { hasNext: () => i < l.length, next: () => { const x = l[i++]; return { getName: () => x.nom, setTrashed: (t) => { x.corbeille = t; } }; } }; } });
  const pad = (n) => String(n).padStart(2, '0');
  const ctx = {
    console, JSON, Math, Date, String, Number, Object, Array, parseFloat, isNaN, Error, Buffer,
    SpreadsheetApp: { create: () => ss, openById: () => ss, flush: () => { verrou.flush++; } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; } }) },
    DriveApp: { createFolder: () => dossier, getFolderById: () => dossier, getFileById: () => ({ getOwner: () => ({ getEmail: () => 'proprietaire@exemple.tn' }), makeCopy: (n) => { if (ctx.copieEnPanne) throw new Error('Quota'); copies.push(copie(n)); } }) },
    MailApp: { sendEmail: (m) => mails.push(m) },
    LockService: { getScriptLock: () => ({ waitLock() { if (verrou.avant) { const f = verrou.avant; verrou.avant = null; f(); } verrou.pris = true; verrou.prises++; }, releaseLock() { verrou.pris = false; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = String(v); }, remove: (k) => { delete cache[k]; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), base64Decode: (s) => Buffer.from(s, 'base64'), base64Encode: (b) => Buffer.from(b).toString('base64'),
      newBlob: function blob(bytes, type, name) { const b = { bytes, type, name, getBytes: () => Buffer.from(bytes), getAs: (t) => blob(bytes, t, name) }; return b; },
      DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (a, s) => crypto.createHash(a).update(s).digest(),
      formatDate: (d, tz, f) => f.replace('yyyy', d.getUTCFullYear()).replace('MM', pad(d.getUTCMonth() + 1)).replace('dd', pad(d.getUTCDate()))
        .replace('HH', pad(d.getUTCHours())).replace('mm', pad(d.getUTCMinutes())).replace('ss', pad(d.getUTCSeconds())).replace(/'/g, '')
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    UrlFetchApp: {
      fetch: (url, o) => {
        const m = url.match(/\/json\/2\/([^/]+)\/([^/]+)$/), corps = JSON.parse(o.payload || '{}');
        appelsOdoo.push({ modele: m[1], methode: m[2], corps });
        const rep = (odoo || {})[m[1] + '/' + m[2]];
        const val = typeof rep === 'function' ? rep(corps) : rep;
        return { getResponseCode: () => (val === undefined ? 404 : 200), getContentText: () => JSON.stringify(val === undefined ? { message: 'inconnu' } : val) };
      }
    },
    Logger: { log() {} }
  };
  vm.createContext(ctx);
  FICHIERS.forEach((f) => vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/' + f, 'utf8'), ctx, { filename: f }));
  vm.runInContext(`aujourdhui_ = function () { return '${aujourdhui}'; }; function viderCache_() { CACHE_TABLES_ = {}; }`, ctx);
  // Chaque appel HTTP repart d'une exécution neuve (pas de cache des onglets entre deux requêtes).
  ctx.appel = (q) => { ctx.viderCache_(); return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(q) } }).t); };
  Object.assign(ctx, { feuilles, props, cache, fichiers, appelsOdoo, verrou, mails, copies });
  return ctx;
}

module.exports = google;
