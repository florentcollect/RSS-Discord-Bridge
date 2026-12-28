const dns = require('node:dns/promises');
const net = require('node:net');

const DELAI_MS = 15000;
const REDIRECTIONS_MAX = 5;
const ENTETES = {
  // Sans ces en-têtes, plusieurs sites refusent la requête (erreurs 403 et 415).
  'User-Agent': 'Mozilla/5.0 (compatible; RSS-Discord-Bridge/2.0)',
  'Accept': 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.7'
};

// Adresses locales, privées ou réservées.
const RESERVEES = new net.BlockList();
for (const [adresse, prefixe] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]
]) RESERVEES.addSubnet(adresse, prefixe, 'ipv4');

function adressePublique(ip) {
  if (net.isIPv4(ip)) return !RESERVEES.check(ip, 'ipv4');
  // Seul 2000::/3 est routé sur Internet ; 2002::/16 et 2001::/32 encapsulent de l'IPv4.
  return /^[23]/.test(ip) && ip.split(':')[0].length === 4 && !/^(2002:|2001:(0{1,4})?:)/.test(ip);
}

function telecharger(url, options = {}) {
  return fetch(url, { headers: ENTETES, signal: AbortSignal.timeout(DELAI_MS), ...options });
}

// Pour les adresses fournies par un flux : refuse tout ce qui mène au réseau
// local, y compris après une redirection.
async function telechargerPublic(url) {
  let cible = new URL(url);
  for (let saut = 0; saut <= REDIRECTIONS_MAX; saut++) {
    if (!/^https?:$/.test(cible.protocol)) throw new Error('Protocole refusé');
    const adresses = await dns.lookup(cible.hostname.replace(/^\[|\]$/g, ''), { all: true });
    if (!adresses.every(a => adressePublique(a.address))) throw new Error('Adresse non publique refusée');
    const reponse = await telecharger(cible, { redirect: 'manual' });
    const suite = reponse.status >= 300 && reponse.status < 400 && reponse.headers.get('location');
    if (!suite) return reponse;
    await reponse.body?.cancel();
    cible = new URL(suite, cible);
  }
  throw new Error('Trop de redirections');
}

// Lit au plus `max` octets décompressés. Au-delà : erreur, ou texte coupé si `tronquer`.
async function lireTexte(reponse, max, { tronquer = false } = {}) {
  const decodeur = new TextDecoder();
  let texte = '';
  let taille = 0;
  for await (const morceau of reponse.body || []) {
    taille += morceau.length;
    if (taille > max) {
      if (!tronquer) throw new Error(`Réponse trop volumineuse (plus de ${Math.round(max / 1e6)} Mo)`);
      return texte + decodeur.decode(morceau.subarray(0, morceau.length - (taille - max)));
    }
    texte += decodeur.decode(morceau, { stream: true });
  }
  return texte + decodeur.decode();
}

module.exports = { telecharger, telechargerPublic, lireTexte, adressePublique, DELAI_MS };
