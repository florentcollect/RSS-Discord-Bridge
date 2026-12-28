const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { trierArticles, lireMemoire, memoriser, chargerHistorique } = require('../lib/historique');
const { imageDuFlux, imageOpenGraph, idYoutube, decoderEntites } = require('../lib/images');
const { adressePublique, telechargerPublic, lireTexte } = require('../lib/reseau');
const { construireMessage, envoyer, ErreurWebhook } = require('../lib/discord');

const jour = n => new Date(Date.UTC(2026, 0, n)).toISOString();
// Flux de l'article n au plus ancien, comme un vrai flux RSS
const flux = n => Array.from({ length: n }, (_, i) => ({ link: `https://x/${n - i}`, title: `A${n - i}`, isoDate: jour(n - i) }));
const liens = items => items.map(i => i.link);

test('plusieurs articles parus entre deux passages sont tous publiés, du plus ancien au plus récent', () => {
  const { aPublier } = trierArticles(flux(6), ['https://x/3', 'https://x/2', 'https://x/1'], false);
  assert.deepStrictEqual(liens(aPublier), ['https://x/4', 'https://x/5', 'https://x/6']);
});

test("passage depuis l'ancien format : les vieux articles jamais publiés ne ressortent pas", () => {
  const { aPublier, aMemoriser } = trierArticles(flux(10), ['https://x/8'], true);
  assert.deepStrictEqual(liens(aPublier), ['https://x/9', 'https://x/10']);
  assert.strictEqual(aMemoriser.length, 8);
});

test('un nouveau flux ne publie que son dernier article', () => {
  const { aPublier, aMemoriser } = trierArticles(flux(10), [], true);
  assert.deepStrictEqual(liens(aPublier), ['https://x/10']);
  assert.strictEqual(aMemoriser.length, 9);
});

test('le surplus au-delà de 5 articles part au passage suivant', () => {
  const historique = { F: { vus: ['https://x/1'] } };
  const publies = [];
  for (let passage = 0; passage < 3; passage++) {
    const { connus, ancienFormat } = lireMemoire(historique, 'F');
    const tri = trierArticles(flux(9), connus, ancienFormat);
    memoriser(historique, 'F', [...tri.aMemoriser, ...liens(tri.aPublier)]);
    publies.push(...liens(tri.aPublier));
  }
  assert.deepStrictEqual(publies, liens(flux(9)).reverse().slice(1));
});

test('un historique illisible arrête le bot au lieu de tout republier', () => {
  const fichier = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rss-')), 'h.json');
  fs.writeFileSync(fichier, '{ cassé');
  assert.throws(() => chargerHistorique(fichier));
});

test("choix de l'image", () => {
  const link = 'https://site.fr/article/';
  assert.strictEqual(imageDuFlux({ link, content: '<img width="1" src="https://a/p.gif"><img src="/photo.jpg?a=1&amp;b=2">' }), 'https://site.fr/photo.jpg?a=1&b=2');
  assert.strictEqual(imageDuFlux({ link, enclosure: { url: 'https://a/son.mp3', type: 'audio/mpeg' } }), null);
  assert.strictEqual(imageDuFlux({ link, 'media:thumbnail': { $: { url: 'https://blogger.googleusercontent.com/img/abc/s72-w400-c/p.jpg' } } }), 'https://blogger.googleusercontent.com/img/abc/s1600/p.jpg');
  assert.strictEqual(imageOpenGraph('<meta content="https://a/tete.jpg" property="og:image">', link), 'https://a/tete.jpg');
  assert.strictEqual(imageOpenGraph('<meta property="og:image" content="https://a/logo.png">', link), null);
  assert.strictEqual(idYoutube('https://www.youtube.com/shorts/EWEVFhDKBs4'), 'EWEVFhDKBs4');
});

test('message Discord : couleur, logo, limites et mentions neutralisées', () => {
  const item = { title: 'T&amp;C ' + 'x'.repeat(400), link: 'https://a/1', contentSnippet: '@everyone ' + 'mot '.repeat(300), isoDate: jour(1) };
  const m = construireMessage('Le Fix', { logo: 'https://a/l.png', couleur: '#FF0000' }, item, 'https://a/i.jpg');
  const [e] = m.embeds;
  assert.strictEqual(e.color, 0xFF0000);
  assert.strictEqual(m.avatar_url, 'https://a/l.png');
  assert.ok(e.title.startsWith('T&C') && e.title.length <= 256 && e.description.length <= 300);
  assert.deepStrictEqual(m.allowed_mentions, { parse: [] });
  assert.strictEqual(construireMessage('X', { logo: 'https://a/l.png', petitLogo: true }, item).avatar_url, undefined);
});

test('envoi : limite de débit, image refusée, webhook supprimé', async t => {
  const reponses = [];
  const recus = [];
  const serveur = http.createServer((req, res) => {
    let corps = '';
    req.on('data', d => { corps += d; });
    req.on('end', () => {
      recus.push(JSON.parse(corps));
      const [code, json] = reponses.shift();
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(json ? JSON.stringify(json) : undefined);
    });
  });
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  t.after(() => serveur.close());
  const url = `http://127.0.0.1:${serveur.address().port}/`;
  const message = construireMessage('F', { logo: 'https://a/l.png' }, { title: 'T', link: 'https://a/1' }, 'https://a/i.jpg');

  reponses.push([429, { retry_after: 0.05 }], [204]);
  assert.strictEqual(await envoyer(url, message), true);

  reponses.push([400, {}], [204]);
  assert.strictEqual(await envoyer(url, message), true);
  assert.strictEqual(recus.at(-1).embeds[0].image, undefined);

  reponses.push([400, {}], [400, {}]);
  assert.strictEqual(await envoyer(url, message), false);

  reponses.push([404, {}]);
  await assert.rejects(envoyer(url, message), ErreurWebhook);
});

test('adresses locales refusées, entités invalides et réponses énormes sans effet', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::']) {
    assert.strictEqual(adressePublique(ip), false, ip);
  }
  for (const ip of ['140.82.121.4', '2606:4700::6810:84e5', '2001:41d0:301::21']) assert.strictEqual(adressePublique(ip), true, ip);
  for (const url of ['http://localhost/', 'http://[::1]/', 'http://2130706433/', 'file:///etc/passwd']) {
    await assert.rejects(telechargerPublic(url), /refusé/, url);
  }
  assert.strictEqual(decoderEntites('&#x110000; &#99999999; &#233;'), '&#x110000; &#99999999; é');
  await assert.rejects(lireTexte(new Response('x'.repeat(50)), 10), /volumineuse/);
  assert.strictEqual(await lireTexte(new Response('x'.repeat(50)), 10, { tronquer: true }), 'x'.repeat(10));
  const debut = Date.now();
  imageOpenGraph('<meta '.repeat(150000), 'https://a/');
  construireMessage('X', {}, { title: '<'.repeat(1e6), link: 'https://a/' });
  assert.ok(Date.now() - debut < 2000);
});

test('feeds.json : adresses et couleurs valides', () => {
  for (const [nom, f] of Object.entries(require('../feeds.json'))) {
    assert.ok(URL.canParse(f.url), nom);
    if (f.logo) assert.match(f.logo, /^https:\/\//, nom);
    if (f.couleur) assert.match(f.couleur, /^#[0-9A-F]{6}$/i, nom);
  }
});
