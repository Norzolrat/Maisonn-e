# Conventions de code — Maisonnée

Ce document couvre le **code**. Le produit est décrit dans `BRIEF.md`. Les deux ne se
mélangent pas : une question « qu'est-ce que l'app doit faire ? » se répond dans `BRIEF.md`,
une question « comment on l'écrit ? » se répond ici.

---

## Règle numéro un : tout passe par le conteneur

Rien ne s'installe sur la machine hôte à part Docker. Aucune commande du projet ne doit
supposer Node ou npm présents localement.

```bash
docker compose exec web npm run test        # ✅
npm run test                                # ❌ jamais
```

Vaut pour `npm install`, `npm run build`, `npx`, tout. Si le conteneur n'est pas lancé :
`docker compose up -d` d'abord, ou `docker compose run --rm web npm install <paquet>` pour
une commande ponctuelle.

Le backend (`db`, `api`) est derrière un profil et ne démarre pas par défaut :

```bash
docker compose --profile backend up
```

---

## Langue

Le code est en français : noms de types, de variables, de fonctions, de fichiers, et
commentaires. C'est déjà le cas du modèle de données au §4 du brief (`Enfant`, `Note`,
`categorie`, `typeAccueil`), et mélanger les deux langues dans le même fichier coûte plus
cher que la traduction.

Exceptions : les mots-clés du langage, les API du navigateur et les noms de paquets.

---

## Vocabulaire de l'interface

Imposé par le §7 du brief, à tenir dans le code **et** dans les chaînes affichées :

| On dit | On ne dit pas |
|---|---|
| note | entrée, enregistrement, item, log |
| journal | historique, feed, timeline |
| fiche | profil, détail, record |
| rapport | document, export, synthèse |
| dicter / écrire | saisir, ajouter, créer |

Un composant qui affiche des notes s'appelle `Journal`, pas `NoteList`.

---

## Structure

```
src/
  db/          Dexie : types (§4), schéma, seed
  lib/         fonctions pures, sans React (dates, couleurs, crypto, pseudonymiseur)
  ui/          composants réutilisables et sans logique métier
  ecrans/      un dossier par écran du §5
  etat/        React Context et hooks
api/           le service Deno
partage/       lu par les deux côtés — voir ci-dessous
```

`partage/` est le seul dossier importé à la fois par le service Deno et par le client. Il
porte aujourd'hui `consigne.ts` : la consigne système et la composition du message, parce
que le §6.3 impose que l'écran d'aperçu montre le prompt réel et que deux copies auraient
divergé. Rien n'y entre qui ne soit lisible des deux côtés : ni Deno, ni navigateur, ni
paquet. Deno exigeant l'extension explicite à l'import, `allowImportingTsExtensions` est
activé côté client, et Compose monte le dossier à côté de `/app` dans le conteneur `api`.

**Il est hors de `api/`, et ce n'est pas du rangement.** `server.proxy` détourne tout `/api`
vers le service Deno. Un fichier de `api/` importé par le client reçoit l'URL `/api/…`, part
au proxy et revient en 404 : le graphe de modules casse et l'application n'affiche plus
qu'une page blanche. Ni `vitest`, qui résout depuis le disque, ni `vite build`, qui
empaquette sans proxy, ne le voient — c'est arrivé, et `src/tests/imports.test.ts` est là
pour que cela ne recommence pas.

Une fonction pure va dans `lib/` et se teste sans monter de composant. Le pseudonymiseur
(§6.3) et la crypto (§6.1) sont les deux modules où cette règle n'admet pas d'exception :
ils sont testés unitairement, isolément.

---

## État

React Context + hooks. Pas de Redux, pas de Zustand, pas de TanStack Query. Le volume est
de six enfants et quelques milliers de notes : Dexie avec `useLiveQuery` couvre le besoin,
et une bibliothèque d'état supplémentaire n'ajouterait que de l'indirection.

---

## TypeScript

- `strict: true`, et on ne le désactive pas fichier par fichier.
- Pas de `any`. Si un type est vraiment inconnu, c'est `unknown` avec un rétrécissement explicite.
- Pas de `!` non-null sauf quand l'invariant est prouvé juste au-dessus, avec un commentaire.
- Les types du §4 du brief sont la référence : ils vivent dans `src/db/types.ts` et ne sont
  pas redéfinis ailleurs.

---

## Style visuel

Les couleurs, tailles de cible, durées de transition du §7 sont des variables CSS déclarées
dans `src/index.css`. On ne réécrit jamais un `#FAF8F5` en dur dans un composant : c'est
`var(--papier)`.

Cibles tactiles : 48 px minimum, 56 px pour Écrire ou dicter / Dicter une note / Rédiger avec l'IA.
Transitions : 150 ms sur les changements d'écran, rien d'autre, et `prefers-reduced-motion`
respecté.

**Un écran tient sur un écran.** L'application se consulte debout, sur un téléphone : ce qui
demande de faire défiler pour atteindre un bouton est un défaut, pas un détail. En pratique :

- un écran d'action se compose avec `<Ecran barre>` et `<BarreActions>` — la barre a un fond
  opaque et l'écran réserve sa hauteur, sinon le contenu se lit à travers les boutons ;
- une liste qui peut s'allonger défile **dans son propre cadre** (`max-h-[45vh] overflow-y-auto`),
  pas en poussant la page ;
- une rangée de champs annoncée « sur une ligne » doit le rester : `flex` sans `flex-wrap`,
  `flex-1` sur chaque champ pour qu'ils fassent la même largeur, et `min-w-0` pour lever le
  `min-width: auto` des éléments flex — sans lui, un `<input type="date">` refuse de
  rétrécir sous sa taille naturelle et passe à la ligne, en désalignant la rangée ;
- une icône ne remplace jamais un nom : elle accompagne un libellé, `aria-hidden` sur le
  dessin et le nom en `sr-only` dans le bouton. Les icônes sont du SVG inline dans
  `src/ui/icones.tsx` — pas de bibliothèque, pas de fichier, le §2 interdisant toute
  ressource externe ;
- une date **proche** se saisit avec le sélecteur natif (`ChampTexte type="date"`), une date
  **lointaine** avec `ChampDate`, qui la découpe en jour / mois / année. Le calendrier du
  navigateur s'ouvre sur le mois courant : excellent pour hier, inutilisable pour une date
  de naissance ;
- garder les champs de saisie à la taille de police du corps. En dessous de 16 px, Safari
  zoome à la prise de focus et l'écran saute ;
- un détail qui s'ouvre sous une grille — le jour d'un calendrier — la chasse hors de l'écran :
  il s'ouvre en modale ;
- avant d'ajouter un raccourci ou un filtre, vérifier qu'il fait gagner plus qu'il ne coûte en
  hauteur. Plusieurs ont été retirés pour cette raison (§5.3, §5.4 du brief) ;
- ce que la plateforme offre déjà ne se redessine pas. La classe `sans-tactile` masque un
  élément là où le système rend le même service — c'est le cas du bouton « Retour », que le
  geste de retour d'Android double. Elle porte sur `(pointer: coarse)` et **jamais** sur une
  largeur d'écran : une fenêtre étroite sur ordinateur n'a pas de geste de retour.

Les classes utilitaires maison (`sans-impression`, `sans-tactile`, `zone-impression`) sont
déclarées dans `src/index.css`, hors de tout `@layer` — c'est ce qui leur fait gagner la
cascade contre les utilitaires Tailwind, sans `!important`.

**Une image que le code affiche s'importe, elle ne se lit pas depuis `public/`.** Un fichier
de `public/` garde une URL fixe : le navigateur qui en tient une copie continue de
l'afficher, et changer le dessin ne change rien à l'écran — un appareil déjà installé peut
rester des semaines sur l'ancienne. Importée (`import dessin from './logo.png'`), elle reçoit
une empreinte dans son nom à chaque build, donc une URL neuve qu'aucun cache ne peut avoir.
`public/` reste réservé à ce qui est désigné par son nom depuis l'extérieur du bundle :
favicons, icônes du manifeste PWA. `npm run icones` écrit aux deux endroits en conséquence.

Ces icônes-là ne peuvent pas porter d'empreinte dans leur nom — le manifeste et `index.html`
les désignent nommément. `vite.config.ts` calcule donc une empreinte de leur **contenu** et
l'ajoute en paramètre (`/icone-192.png?v=…`). Sans elle, l'icône posée sur l'écran d'accueil
reste celle de l'installation : Android la capture une fois et ne la relit jamais, même
après réinstallation si le fichier est encore en cache. Le `?v=` est neutralisé côté service
worker par `ignoreURLParametersMatching`, pour que le précache réponde quand même hors ligne.

---

## Sécurité — les règles qui ne se négocient pas

Elles viennent du §2 du brief et une revue les vérifie à chaque fin de phase.

- **Aucune clé d'API dans le bundle client**, y compris temporairement pour tester. Tout ce
  qui est préfixé `VITE_` finit dans le JavaScript public : n'y mettre que du public.
- **Aucune ressource chargée depuis un CDN** : polices, scripts, styles, images. Les polices
  sont vendues dans le bundle via les paquets `@fontsource`.
- **Aucune télémétrie, aucun analytics.**
- **Rien ne part vers l'IA sans passer par le pseudonymiseur** (§6.3), et sans l'écran
  d'aperçu qui montre la charge utile réelle.
- **Le service `api` ne journalise aucun corps de requête.**
- Le nom de famille complet n'est jamais stocké — seulement l'initiale.
- **La phrase secrète est tirée au sort, jamais saisie par l'utilisatrice** (§6.1). Elle est
  l'identité du compte : ne jamais la journaliser, ne jamais la remettre à l'écran une fois
  notée, ne jamais la faire transiter — le serveur ne reçoit que le secret dérivé.
- **Aucun jeu de données d'exemple dans l'application.** `src/tests/donneesDeTest.ts` existe
  pour les tests et n'est importé que par eux : l'application démarre vide.

---

## Tests

Vitest. On ne cherche pas la couverture pour la couverture. Ce qui est testé sans
discussion :

- le pseudonymiseur, y compris un test qui **échoue si un prénom d'enfant apparaît dans le
  corps de requête sortant** (§6.3) ;
- la crypto : un aller-retour chiffrement/déchiffrement, la dérivation de clé, et le fait
  qu'une phrase seule redonne la **même** clé sur un autre appareil (§6.1) ;
- le générateur de phrase secrète : la liste fait bien 512 mots distincts, le tirage couvre
  toute la liste, et la saisie tolère casse, accents et espaces en trop ;
- la résolution de conflit de synchronisation, pierres tombales comprises ;
- la reprise de session quand le serveur ne reconnaît plus le jeton, et le fait
  qu'elle **ne boucle pas** — le serveur émet un jeton neuf à chaque appel, donc
  une reprise non bornée le martèlerait indéfiniment ;
- les fonctions de date (calcul d'âge, bornes de période).

```bash
docker compose exec web npm run test
```

Le service `api` a ses propres tests, en Deno. Ils portent sur ce que le client
ne peut pas voir : la pagination du curseur de synchronisation et le cloisonnement
des comptes.

```bash
docker compose --profile backend run --rm api deno test --allow-net --allow-env
```

Ils travaillent sur une base **créée et détruite à chaque exécution**, jamais sur
celle en service : un test qui laisserait un compte à moitié écrit dans la vraie
base coûterait plus cher que le défaut qu'il cherche.

---

## Git

- Branche `main`.
- Messages de commit en français, à l'impératif : « ajoute le schéma Dexie », pas « ajout du
  schéma » ni « added schema ».
- On ne commite ni ne pousse sans demande explicite.
- `.env` n'est jamais versionné. Vérifier avec `git check-ignore .env` avant tout doute.
