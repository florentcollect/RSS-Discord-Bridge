const fs = require('fs');

// Nombre d'articles récents examinés par flux, et de liens gardés en mémoire.
// La mémoire est plus grande que la fenêtre : un article qui sort puis revient
// dans la fenêtre (suppression, tri différent) n'est pas publié deux fois.
const FENETRE = 20;
const MEMOIRE_PAR_FLUX = 60;
const MAX_PUBLICATIONS_PAR_FLUX = 5;

function chargerHistorique(fichier) {
  if (!fs.existsSync(fichier)) {
    return {};
  }
  // Un fichier illisible doit arrêter le bot : repartir de zéro republierait des articles.
  return JSON.parse(fs.readFileSync(fichier, 'utf8'));
}

function sauverHistorique(fichier, historique) {
  // Écriture puis renommage : une coupure ne laisse pas un fichier à moitié écrit.
  const temporaire = `${fichier}.tmp`;
  fs.writeFileSync(temporaire, JSON.stringify(historique, null, 2) + '\n');
  fs.renameSync(temporaire, fichier);
}

// Format actuel : { vus: [liens] }, tous les articles déjà rencontrés.
// Ancien format : liste (ou texte seul) des derniers articles publiés seulement.
function lireMemoire(historique, nom) {
  const memoire = historique[nom];
  if (memoire?.vus) return { connus: memoire.vus, ancienFormat: false };
  return { connus: [].concat(memoire || []), ancienFormat: true };
}

function memoriser(historique, nom, liens) {
  const { connus } = lireMemoire(historique, nom);
  historique[nom] = { vus: [...new Set([...liens, ...connus])].slice(0, MEMOIRE_PAR_FLUX) };
}

// Articles du plus récent au plus ancien, sans doublon ni article sans lien.
function articlesRecents(items) {
  const vus = new Set();
  const articles = items.filter(item => {
    if (!item.link || vus.has(item.link)) return false;
    vus.add(item.link);
    return true;
  });
  const date = item => Date.parse(item.isoDate || '');
  if (articles.every(item => !Number.isNaN(date(item)))) {
    articles.sort((a, b) => date(b) - date(a));
  }
  return articles.slice(0, FENETRE);
}

/**
 * Sépare les articles à publier (du plus ancien au plus récent) des liens à
 * mémoriser sans les publier.
 * `ancienFormat` : mémoire écrite par la version 1 du bot, qui ne retenait que
 * les articles publiés. Seuls les articles plus récents que le dernier publié
 * comptent alors comme nouveaux.
 */
function trierArticles(items, connus, ancienFormat) {
  const recents = articlesRecents(items);
  const premierConnu = recents.findIndex(item => connus.includes(item.link));

  let nouveaux;
  if (premierConnu === -1) {
    // Nouveau flux, ou adresses toutes changées : un seul article, pas d'avalanche.
    nouveaux = recents.slice(0, 1);
  } else if (ancienFormat) {
    nouveaux = recents.slice(0, premierConnu);
  } else {
    nouveaux = recents.filter(item => !connus.includes(item.link));
  }

  const liensNouveaux = new Set(nouveaux.map(item => item.link));
  return {
    // Le surplus n'est ni publié ni mémorisé : il partira au passage suivant.
    aPublier: nouveaux.reverse().slice(0, MAX_PUBLICATIONS_PAR_FLUX),
    aMemoriser: recents.map(item => item.link).filter(lien => !liensNouveaux.has(lien))
  };
}

module.exports = {
  MEMOIRE_PAR_FLUX, MAX_PUBLICATIONS_PAR_FLUX,
  chargerHistorique, sauverHistorique, lireMemoire, memoriser, trierArticles
};
