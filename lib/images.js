const { telecharger, telechargerPublic, lireTexte } = require('./reseau');

const TAILLE_PAGE_MAX = 1e6;

// Pixels de suivi, émojis, avatars et boutons de partage : jamais une illustration.
const IMAGES_IGNOREES = /feedburner|feedsportal|gravatar|s\.w\.org|\/emoji\/|\/smilies\/|pixel|spacer|doubleclick|stats\.wp|addtoany|\.svg(\?|$)/i;

function caractere(code, original) {
  return code <= 0x10FFFF ? String.fromCodePoint(code) : original;
}

function decoderEntites(texte) {
  return texte
    .replace(/&#x([0-9a-f]+);/gi, (e, n) => caractere(parseInt(n, 16), e))
    .replace(/&#(\d+);/g, (e, n) => caractere(Number(n), e))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

function urlImage(url, base) {
  if (!url) return null;
  try {
    const absolue = new URL(decoderEntites(url.trim()), base);
    if (!/^https?:$/.test(absolue.protocol) || IMAGES_IGNOREES.test(absolue.href)) return null;
    // Blogger fournit des vignettes de 72 px : demander la grande version.
    return absolue.href.replace(/\/s\d+(-[a-z0-9-]+)?\/(?=[^/]+$)/, '/s1600/').replace(/=s72[-\w]*$/, '=s1600');
  } catch {
    return null;
  }
}

function attribut(balise, nom) {
  const m = balise.match(new RegExp(`\\s${nom}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[2] ?? m[3]) : null;
}

function premiereImageHtml(html, base) {
  for (const [balise] of html.matchAll(/<img\b[^<>]{0,4000}>/gi)) {
    const largeur = parseInt(attribut(balise, 'width'), 10);
    if (largeur && largeur < 100) continue;
    const url = urlImage(attribut(balise, 'data-src') || attribut(balise, 'src'), base);
    if (url) return url;
  }
  return null;
}

function imageDuFlux(item) {
  const { enclosure } = item;
  if (enclosure?.url && (enclosure.type?.startsWith('image/') || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(enclosure.url))) {
    const url = urlImage(enclosure.url, item.link);
    if (url) return url;
  }
  const media = item['media:content']?.$;
  const candidates = [
    media && (media.medium === 'image' || media.type?.startsWith('image/')) ? media.url : null,
    item['media:group']?.['media:thumbnail']?.[0]?.$?.url,
    item['media:thumbnail']?.$?.url
  ];
  for (const candidate of candidates) {
    const url = urlImage(candidate, item.link);
    if (url) return url;
  }
  return premiereImageHtml(item['content:encoded'] || item.content || '', item.link);
}

// Image d'en-tête déclarée par la page de l'article (og:image).
function imageOpenGraph(html, base) {
  for (const cle of ['og:image', 'og:image:url', 'twitter:image']) {
    for (const [balise] of html.matchAll(/<meta\b[^<>]{0,4000}>/gi)) {
      if ((attribut(balise, 'property') || attribut(balise, 'name')) === cle) {
        const url = urlImage(attribut(balise, 'content'), base);
        if (url && !/logo|favicon|default/i.test(new URL(url).pathname)) return url;
      }
    }
  }
  return null;
}

function idYoutube(lien) {
  return lien?.match(/youtube\.com\/(?:watch\?v=|shorts\/)([\w-]{11})/)?.[1] || null;
}

async function trouverImage(item) {
  const video = idYoutube(item.link);
  if (video) {
    // La miniature HD n'existe pas pour toutes les vidéos.
    const hd = `https://i.ytimg.com/vi/${video}/maxresdefault.jpg`;
    try {
      const reponse = await telecharger(hd, { method: 'HEAD' });
      if (reponse.ok) return hd;
    } catch { /* on garde la miniature standard */ }
    return `https://i.ytimg.com/vi/${video}/hqdefault.jpg`;
  }

  try {
    const reponse = await telechargerPublic(item.link);
    if (reponse.ok && /html/i.test(reponse.headers.get('content-type') || '')) {
      const image = imageOpenGraph(await lireTexte(reponse, TAILLE_PAGE_MAX, { tronquer: true }), reponse.url || item.link);
      if (image) return image;
    }
  } catch { /* page inaccessible : on se contente du flux */ }

  return imageDuFlux(item);
}

module.exports = { trouverImage, imageDuFlux, imageOpenGraph, idYoutube, decoderEntites };
