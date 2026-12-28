const path = require('path');
const RSSParser = require('rss-parser');
const { telecharger, lireTexte, DELAI_MS } = require('./lib/reseau');
const { trouverImage } = require('./lib/images');
const { construireMessage, envoyer, pause, ErreurWebhook } = require('./lib/discord');
const {
  chargerHistorique, sauverHistorique, lireMemoire, memoriser, trierArticles
} = require('./lib/historique');

const FICHIER_HISTORIQUE = process.env.LAST_POSTS_FILE || path.join(__dirname, 'last_posts.json');
const TAILLE_FLUX_MAX = 20e6;
const PAUSE_ENTRE_ENVOIS_MS = 1500;

const parser = new RSSParser({
  customFields: {
    item: ['media:group', 'media:thumbnail', 'media:content', 'content:encoded']
  }
});

async function lireFlux(url) {
  const reponse = await telecharger(url);
  if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
  return parser.parseString(await lireTexte(reponse, TAILLE_FLUX_MAX));
}

async function main() {
  // --apercu : affiche les messages sans rien envoyer ni mémoriser.
  const apercu = process.argv.includes('--apercu');
  const debut = Date.now();
  console.log(`=== Démarrage RSS Discord Bridge${apercu ? ' (aperçu)' : ''} ===`);

  const webhookUrl = process.env.DISCORD_WEBHOOK;
  if (!webhookUrl && !apercu) {
    throw new Error('Variable DISCORD_WEBHOOK non définie');
  }

  const feeds = Object.entries(require('./feeds.json'));
  const historique = chargerHistorique(FICHIER_HISTORIQUE);
  const sauver = () => { if (!apercu) sauverHistorique(FICHIER_HISTORIQUE, historique); };

  let publies = 0;
  let erreurs = 0;

  for (const [index, [nom, config]] of feeds.entries()) {
    const prefixe = `[${index + 1}/${feeds.length}] ${nom}`;
    try {
      const flux = await lireFlux(config.url);
      const { connus, ancienFormat } = lireMemoire(historique, nom);
      const { aPublier, aMemoriser } = trierArticles(flux.items, connus, ancienFormat);
      console.log(`${prefixe} : ${aPublier.length} nouveau(x)`);

      // Mémorisé avant l'envoi : si l'envoi échoue, seuls les articles
      // réellement nouveaux restent à publier au passage suivant.
      if (aMemoriser.length) {
        memoriser(historique, nom, aMemoriser);
        sauver();
      }

      for (const item of aPublier) {
        let message;
        try {
          message = construireMessage(nom, config, item, await trouverImage(item));
        } catch (erreur) {
          // Article malformé : l'ignorer pour ne pas bloquer le reste du flux.
          console.error(`  -> IGNORÉ (${erreur.message}) : ${item.link}`);
          memoriser(historique, nom, [item.link]);
          sauver();
          continue;
        }
        if (apercu) {
          console.log(JSON.stringify(message));
        } else {
          const accepte = await envoyer(webhookUrl, message);
          if (!accepte) console.error(`  -> REFUSÉ par Discord : ${item.link}`);
          memoriser(historique, nom, [item.link]);
          sauver();
          await pause(PAUSE_ENTRE_ENVOIS_MS);
        }
        publies++;
      }
    } catch (erreur) {
      if (erreur instanceof ErreurWebhook) throw erreur;
      erreurs++;
      const detail = erreur.name === 'TimeoutError' ? `pas de réponse en ${DELAI_MS / 1000}s` : erreur.message;
      console.error(`${prefixe} : ERREUR ${detail}`);
    }
  }

  console.log(`=== Terminé en ${((Date.now() - debut) / 1000).toFixed(1)}s : ${publies} article(s), ${erreurs} flux en erreur ===`);
}

main().catch(erreur => {
  console.error('ERREUR FATALE:', erreur.message);
  process.exit(1);
});
