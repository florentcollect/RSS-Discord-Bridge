# CLAUDE.md - RSS-Discord-Bridge

## Projet

Bot automatise qui surveille 43 flux RSS (blogs JDR, chaines YouTube, podcasts, editeurs FR/EN) et pousse les nouveaux articles dans un salon Discord via webhook. Tourne sur GitHub Actions (cron horaire).

- **Repo** : https://github.com/florentcollect/RSS-Discord-Bridge
- **Origine** : fork de Gabryel666/RSS-Discord-Bridge (detache, aucune synchro upstream)
- **Langage** : Node.js 24 (CommonJS, `require()`)
- **Dependances** : `rss-parser` (envoi Discord et telechargements via `fetch` natif)
- **Hebergement** : GitHub Actions (pas de serveur, pas de base de donnees)
- **Branche principale** : `main` (la branche locale `master` est obsolete)

## Architecture

```
main.js                  Script principal (boucle sur les flux)
lib/reseau.js            Telechargement (delai 15 s, en-tetes)
lib/images.js            Choix de l'image (miniature YouTube HD, og:image, puis flux)
lib/discord.js           Construction et envoi des messages
lib/historique.js        Anti-doublons
test/                    Tests (`npm test`)
feeds.json               Liste des 43 flux RSS (url, logo, couleur, petitLogo)
last_posts.json          Memoire des articles deja envoyes (auto-gere, commite par le bot)
.github/workflows/
  rss-check.yml          Workflow GitHub Actions (cron + concurrency + retry push)
package.json             Dependances npm
```

## Fonctionnement

1. Le cron declenche le workflow toutes les heures (`17 * * * *`)
2. `main.js` charge `feeds.json` et `last_posts.json`
3. Pour chaque flux, telecharge le RSS avec un timeout de 15 secondes
4. Compare les 20 articles les plus recents avec l'historique (60 URLs par flux, format `{ vus: [...] }`)
5. Publie les nouveaux, du plus ancien au plus recent, 5 au maximum par flux et par passage (le surplus part au passage suivant). Un nouveau flux ne publie que son dernier article
6. Sauvegarde `last_posts.json` apres chaque envoi
7. Le workflow commit et push `last_posts.json` avec retry (3 tentatives + rebase)

## Conventions code

- **Langue** : commentaires et logs en francais
- **Style** : CommonJS (`require`), `async/await`, `for...of` pour les boucles async
- **Nommage** : camelCase pour les fonctions, UPPER_SNAKE_CASE pour les constantes
- **Erreurs** : try/catch par flux (un flux en erreur ne bloque pas les autres)
- **Rate limiting** : 1500ms entre chaque envoi Discord
- **Anti-doublons** : historique de 60 URLs par flux, migration auto de l'ancien format (array -> `{ vus }`)

## Variables d'environnement

| Variable | Description | Stockage |
|---|---|---|
| `DISCORD_WEBHOOK` | URL du webhook Discord | GitHub Secrets |

## Workflow GitHub Actions

- **Cron** : `17 * * * *` (toutes les heures ; en pratique GitHub espace les passages de 4 a 8 h, constate en decembre 2026)
- **Concurrency** : `group: rss-check` (empeche les runs paralleles)
- **Timeout** : 15 min sur le job
- **Push** : retry 3x avec `git pull --rebase`
- **Declenchement manuel** : `workflow_dispatch` disponible

## Historique des problemes resolus

### Doublons Discord
- Causes : runs paralleles, `node_modules/` commite (salissait le working tree), historique a 1 seul lien
- Fix : concurrency group, historique 5 URLs/flux, nettoyage node_modules avant git ops

### Runs de 41+ minutes
- Cause : `parseURL()` sans timeout sur des flux qui ne repondaient pas
- Fix : `parseWithTimeout()` (15s), timeout-minutes: 15 sur le job, cron passe a 1h

### Pas de vignettes Discord
- Cause : `webhook.send(string)` en texte brut
- Fix : embeds avec image (voir `lib/images.js`)

## Dette technique

- **`release notes.md` obsolete** : decrit des fonctionnalites qui ne sont plus dans le code actuel
- **Branche locale `master` desynchronisee** : tout le travail recent est sur `origin/main`

## Flux RSS surveilles (43 flux)

### Communaute FR (17 blogs/podcasts + 6 YouTube)
Le Fix, Le Grog, PTGPTB, Radio Roliste, Geek Powa, Jeuxderole.com, Hugin & Munin, Guerre & plomb JDR, Le Cyberspace de Jerome Darmont, Fletch and Friends, Le Point de Polgara, d100.fr, A la table de Feldo, SCRiiiPT, Gus & Co (JDR), Game of Roles (Podcast Acast), Geek Powa (Podcast), La Cellule, Roliskatonic, Ind100, La Bonne Auberge, SciFi-Universe (critiques + actualites)

### Editeurs internationaux (8 blogs)
Free League Publishing, Kobold Press, Monte Cook Games, Evil Hat Productions, Pelgrane Press, Modiphius Entertainment, Agate Editions, Critical Role (Blog)

### YouTube EN (7 chaines)
Matthew Colville, Critical Role, Chaosium, Ginny Di, How to be a Great GM, Web DM, Roll For Combat

### Medias EN (2 blogs)
Dicebreaker, Geek Native

### YouTube FR (3 chaines)
Au bazar d'Hectelyon, Caverne Du Roliste, Imagine ton aventure

## Gotchas

- **Push local souvent rejeté** : le workflow auto-commit `last_posts.json` fait avancer `origin/main`. Faire `git stash && git pull --rebase && git push && git stash pop` si des fichiers locaux non commités bloquent le rebase.

## Developpement local

```bash
git clone https://github.com/florentcollect/RSS-Discord-Bridge.git
cd RSS-Discord-Bridge
npm ci
npm test
npm run apercu   # affiche les messages sans rien envoyer
DISCORD_WEBHOOK="https://discord.com/api/webhooks/..." node main.js
```
