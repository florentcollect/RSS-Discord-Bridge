const { decoderEntites } = require('./images');

const COULEUR_PAR_DEFAUT = '#5865F2';
const LONGUEUR_DESCRIPTION = 300;
const ESSAIS_MAX = 4;

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function couper(texte, max) {
  if (texte.length <= max) return texte;
  const coupe = texte.slice(0, max - 1);
  const espace = coupe.lastIndexOf(' ');
  return (espace > max / 2 ? coupe.slice(0, espace) : coupe).trimEnd() + '…';
}

function nettoyer(texte) {
  return decoderEntites(String(texte).slice(0, 20000))
    .replace(/<[^<>]+>/g, ' ')
    // Signature ajoutée par WordPress à la fin des extraits
    .replace(/(L[’']article|The post)\s.{0,300}?(est apparu en premier sur|appeared first on)[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function construireMessage(nom, config, item, image) {
  const description = item.contentSnippet
    || item['media:group']?.['media:description']?.[0]
    || '';
  const embed = {
    author: { name: couper(nom, 256), ...(config.logo && { icon_url: config.logo }) },
    title: couper(nettoyer(item.title || '') || 'Nouvel article', 256),
    url: item.link,
    color: parseInt((config.couleur || COULEUR_PAR_DEFAUT).slice(1), 16)
  };
  const texte = couper(nettoyer(description), LONGUEUR_DESCRIPTION);
  if (texte) embed.description = texte;
  if (image) embed.image = { url: image };
  if (item.isoDate) embed.timestamp = item.isoDate;

  const message = { embeds: [embed], allowed_mentions: { parse: [] } };
  // Discord refuse les pseudos de webhook contenant « discord » ou « clyde ».
  if (!/discord|clyde/i.test(nom)) message.username = couper(nom, 80);
  if (config.logo && !config.petitLogo) message.avatar_url = config.logo;
  return message;
}

class ErreurWebhook extends Error {}

// Renvoie true si le message est publié, false si Discord refuse son contenu.
async function envoyer(webhookUrl, message) {
  let corps = message;
  for (let essai = 1; essai <= ESSAIS_MAX; essai++) {
    const reponse = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(15000)
    });
    if (reponse.ok) return true;

    if (reponse.status === 429) {
      const { retry_after: secondes = 5 } = await reponse.json().catch(() => ({}));
      await pause(secondes * 1000 + 250);
    } else if (reponse.status === 400) {
      const embed = corps.embeds[0];
      if (!embed.image && !corps.avatar_url) return false;
      // Une adresse d'image invalide fait refuser tout le message : réessayer sans.
      const { image, author, ...reste } = embed;
      const { avatar_url, ...message400 } = corps;
      corps = { ...message400, embeds: [{ ...reste, author: { name: author.name } }] };
    } else if ([401, 403, 404].includes(reponse.status)) {
      throw new ErreurWebhook(`Webhook Discord refusé (HTTP ${reponse.status})`);
    } else {
      await pause(2000 * essai);
    }
  }
  throw new Error(`Discord ne répond pas correctement après ${ESSAIS_MAX} essais`);
}

module.exports = { construireMessage, envoyer, pause, ErreurWebhook };
