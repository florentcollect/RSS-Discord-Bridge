const DELAI_MS = 15000;
const ENTETES = {
  // Sans ces en-têtes, plusieurs sites refusent la requête (erreurs 403 et 415).
  'User-Agent': 'Mozilla/5.0 (compatible; RSS-Discord-Bridge/2.0)',
  'Accept': 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.7'
};

function telecharger(url, options = {}) {
  return fetch(url, { headers: ENTETES, signal: AbortSignal.timeout(DELAI_MS), ...options });
}

module.exports = { telecharger, DELAI_MS };
