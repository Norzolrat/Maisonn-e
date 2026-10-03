# Brief projet — « Maisonnée », application de suivi pour assistante familiale

> Ce document décrit le **produit**. Les conventions de code sont dans `CLAUDE.md`.
> Les deux ne se mélangent pas.
>
> Plusieurs points ont été arbitrés après la rédaction initiale et sont intégrés au corps
> du document. Ils sont récapitulés dans le « Journal des décisions » en fin de fichier.

---

## 1. Contexte

L'utilisatrice est **assistante familiale** : elle accueille à son domicile jusqu'à six enfants confiés par l'Aide Sociale à l'Enfance. Son employeur lui demande des écrits professionnels réguliers (rapports de situation, notes d'incident, contributions au Projet Pour l'Enfant). Elle n'a pas le temps de les rédiger : elle observe toute la journée, mais s'assoit rarement.

**Le problème n'est pas la saisie, c'est la page blanche en fin de trimestre.**

L'application doit donc :
1. rendre la capture d'une observation quasi instantanée, à la voix, debout, une main occupée ;
2. transformer un mois de notes éparses en un brouillon de rapport structuré qu'elle relit et corrige.

Le rapport final reste **son** écrit professionnel. L'application produit un brouillon, jamais un document à signer tel quel. Ce principe doit transparaître dans l'interface (le mot « brouillon » apparaît sur le document généré).

**Un compte par personne, isolé des autres.** Un même serveur héberge plusieurs assistantes familiales : chacune a sa phrase secrète (§6.1), qui désigne son compte et lui seul. Ce n'est pas pour autant du travail d'équipe — pas de rôles, pas d'invitations, pas de partage, aucun écran ne montre qu'un autre compte existe. Chaque compte est un silo : ce qu'il contient n'est lisible que par sa phrase, y compris pour l'administrateur du serveur.

---

## 2. Contraintes non négociables

Ces données concernent des **mineurs placés** : santé, situation familiale, comportement. C'est la catégorie la plus sensible du RGPD. Les règles suivantes ne sont pas des préférences, elles conditionnent l'architecture.

| Règle | Implication technique |
|---|---|
| Les données ne transitent jamais en clair vers un serveur | Chiffrement côté client (AES-GCM, Web Crypto) avant tout envoi réseau |
| Le serveur ne doit jamais pouvoir lire les données | Clé dérivée d'une phrase secrète locale (PBKDF2), jamais transmise |
| L'IA ne reçoit jamais d'identité | Couche de pseudonymisation obligatoire avant chaque appel (§6.3) |
| Pas de clé d'API dans le bundle client | Tous les appels IA passent par le service serveur |
| Auto-hébergement, en Union Européenne | Base et service serveur tournent sur une machine contrôlée par l'utilisatrice. Aucun service tiers managé. |
| L'app fonctionne sans réseau | Local-first : IndexedDB est la source de vérité, le serveur n'est qu'un miroir de synchronisation |

Aucune télémétrie, aucun analytics, aucune police ou script chargé depuis un CDN tiers (polices auto-hébergées).

### 2.1 La seule sortie de données assumée

La génération de rapport appelle la passerelle OmniRoute (`https://ia.sa-info.fr`), qui est par définition hors du périmètre auto-hébergé. C'est **l'unique flux sortant** de l'application, et il est encadré :

- il ne transporte que du texte **pseudonymisé** (§6.3), jamais un identifiant ;
- il ne part que sur action explicite de l'utilisatrice, après un écran d'aperçu montrant exactement ce qui sera envoyé ;
- le service serveur qui le relaie ne journalise aucun corps de requête et ne persiste rien ;
- ce fonctionnement est écrit en clair dans les réglages de l'application.

Tout le reste — notes, fiches, rapports, sauvegardes — ne quitte jamais l'infrastructure de l'utilisatrice, et n'en sort que chiffré.

---

## 3. Stack

- **Vite + React + TypeScript**
- **Tailwind CSS v4**
- **Dexie.js** (IndexedDB) — source de vérité locale
- **Postgres** — miroir de synchronisation, ne stocke que des blobs chiffrés
- **Micro-API** (Deno + Hono) — trois routes : authentification, synchronisation, proxy IA
- **Web Crypto API** — chiffrement client
- **Web Speech API** — dictée navigateur, avec repli (§6.2)
- **docx** (npm) — export Word
- **PWA installable** (vite-plugin-pwa), utilisable sur téléphone et sur ordinateur
- **Docker + Docker Compose** — environnement de développement et image de production (§3.1)

Pas de framework d'état lourd. React Context + hooks suffisent pour ce volume.

**Pourquoi pas Supabase.** En auto-hébergement, Supabase perd son intérêt principal (l'infra gérée), et comme le serveur ne voit que des blobs opaques, l'essentiel de ce qu'il apporte est inutilisable : les politiques RLS n'ont aucune colonne métier sur laquelle statuer, l'API REST générée n'a aucun champ à exposer, le temps réel et le storage ne servent pas. Restait ~10 conteneurs à maintenir pour une seule utilisatrice. Deux conteneurs et environ trois cents lignes d'API font le même travail, avec une surface de mise à jour bien plus petite.

### 3.1 Conteneurisation

**Rien ne s'installe sur la machine hôte à part Docker.** Aucune commande du projet ne doit supposer Node ou npm installés localement. Un dépôt fraîchement cloné doit démarrer avec `docker compose up`, sans autre prérequis.

**`docker-compose.yml` — développement**

| Service | Profil | Rôle |
|---|---|---|
| `web` | (défaut) | Node 22 alpine (`Dockerfile.dev`), serveur Vite en mode dev, port 5173, volume monté sur le code avec `node_modules` en volume nommé pour ne pas écraser l'installation du conteneur. Le conteneur tourne sous un utilisateur non root, sans quoi tout ce qu'il écrit dans le dossier monté appartiendrait à root. |
| `db` | `backend` | Postgres 16, volume nommé pour les données |
| `api` | `backend` | Deno, la micro-API. Seul détenteur de la clé OmniRoute. |

`docker compose up` ne démarre que `web` : c'est tout ce qu'il faut jusqu'à la phase 3, et le
démarrage reste de l'ordre de la seconde. Le backend se lance avec
`docker compose --profile backend up`.

Le rechargement à chaud doit fonctionner à travers le volume monté. Sur certains systèmes de fichiers cela impose `usePolling` dans la configuration Vite — le vérifier plutôt que le supposer.

**`Dockerfile` — production**

Build multi-étapes : étape Node pour compiler, puis image finale **Caddy** servant les fichiers statiques. Caddy plutôt que nginx pour le HTTPS automatique et une configuration de dix lignes. L'image finale ne contient ni Node, ni sources, ni `node_modules`.

**Variables d'environnement** — un `.env.example` versionné, un `.env` jamais versionné. Seules les variables `VITE_*` sont injectées au build du front, et elles sont publiques par construction. La clé d'API OmniRoute n'apparaît que dans l'environnement du service `api`, jamais dans le service `web`, jamais dans une étape de build du front. Le `.dockerignore` exclut `.env`, `.git` et `node_modules`.

**Piège à anticiper** — la Web Speech API exige un contexte sécurisé. `localhost` est considéré comme sûr, mais pas une IP de réseau local : tester la dictée sur un téléphone contre le conteneur de développement demandera un service `caddy-dev` en `tls internal` devant Vite. À régler au moment de la phase 2, pas avant.

---

## 4. Modèle de données

```ts
// `inactif` est un statut d'accueil, pas un booléen à côté : les deux ne
// pouvaient que se contredire. Un enfant inactif reste consultable.
type TypeAccueil = 'permanent' | 'relais' | 'urgence' | 'inactif';

type Enfant = {
  id: string;
  prenom: string;
  initialeNom: string;          // on ne stocke pas le nom complet
  dateNaissance: string;        // ISO
  dateArrivee: string;
  typeAccueil: TypeAccueil;
  niveauScolaire?: string;      // « CE2 », « 6e », « Moyenne section »…
  couleur: string;              // identifiant visuel, voir §7
};

type CategorieNote =
  | 'observation'
  | 'sante'
  | 'scolarite'
  | 'famille'        // visites, appels, retours
  | 'incident'
  | 'activite';

type Note = {
  id: string;
  enfantId: string;
  date: string;               // ISO, date de l'observation (≠ date de saisie)
  creeLe: string;
  categorie: CategorieNote;
  contenu: string;
  source: 'clavier' | 'dictee';
  brouillon: boolean;         // dictée non relue
};

type Rapport = {
  id: string;
  enfantId: string;
  debut: string;
  fin: string;
  categories: CategorieNote[];
  notesIds: string[];
  contenu: string;            // markdown éditable
  genereLe: string;
};
```

`categorie` reste au modèle mais **ne se choisit plus** : aucun écran ne la propose, et toute note écrite depuis vaut `observation`. Le §5.3 en faisait l'élément central, celui qui devait permettre au rapport de s'organiser sans intervention ; à l'usage, elle annonçait ce que le texte de la note disait déjà, au prix d'un geste à chaque saisie. Le champ n'est pas retiré du modèle : les rapports déjà écrits s'appuient dessus, et le §6.4 y revient.

`Enfant` ne porte que l'identité. Le cadre administratif, la santé, les liens familiaux et le quotidien y figuraient et en ont été retirés : c'était une seconde saisie de ce que le journal raconte déjà, et une fiche qu'on ne remplit qu'à l'arrivée vieillit sans qu'on s'en aperçoive. Ce qui doit être su se dit dans une note, qui est datée. Le niveau scolaire fait exception — il change la lecture d'une note et tient sur une ligne.

---

## 5. Écrans

### 5.1 Tableau de bord
Grille des enfants accueillis. Chaque carte : prénom, âge, badge du type d'accueil, date de la dernière note, nombre de notes cette semaine. Une carte sans note depuis plus de sept jours se signale discrètement (ce n'est pas une alerte culpabilisante, c'est un repère).

En bas de l'écran, un **bouton de capture rapide** persistant : appui long ou simple → choix de l'enfant → dictée immédiate. C'est le chemin le plus utilisé de toute l'application, il doit tenir en deux gestes.

### 5.2 Fiche enfant
Deux onglets : **Journal** et **Fiche**, sur la **même rangée** que le choix d'affichage du journal (liste ou calendrier), placé à droite. Empilés, ils prenaient deux lignes en haut de chaque écran pour quatre boutons.

Le choix d'affichage y tient par des **icônes** — trois lignes pour la liste, une grille de mois pour le calendrier — parce que deux libellés de plus ne tenaient pas sur la largeur d'un téléphone. Elles sont décoratives : chaque bouton garde son nom pour les lecteurs d'écran, conformément au §7 qui interdit l'icône à décoder.

**Journal** — les notes groupées par jour, du plus récent au plus ancien. Chargement progressif. Un jour vide n'affiche rien plutôt qu'un vide décoratif. Deux vues : **liste** et **calendrier**.

En calendrier, le détail d'un jour s'ouvre **en modale**. Déplié sous la grille, il repoussait le calendrier hors de l'écran et obligeait à défiler pour revenir au jour suivant.

Le dernier jour ouvert reste **désigné** une fois la modale refermée, et une note écrite ensuite le porte — depuis la modale comme depuis la barre d'actions. Sans cela, désigner un jour au calendrier puis écrire donnait une note datée d'aujourd'hui, ce qui est exactement l'inverse de ce qu'on venait de demander. Revenir à la liste, qui ne désigne aucun jour, l'oublie.

Les filtres par catégorie ont été retirés : la catégorie ne se choisit plus à la saisie (§5.3), filtrer dessus ne trierait plus que du vide.

**Fiche** — l'identité du §4, en édition directe (pas de mode « modifier » séparé) : prénom, initiale, date de naissance, date d'arrivée, niveau scolaire, type d'accueil.

Les deux dates se choisissent en **trois listes — jour, mois, année** — et non par le calendrier du navigateur : celui-ci s'ouvre sur le mois courant, et une date de naissance s'y trouve à une centaine de retours en arrière, mois par mois. Le calendrier natif reste en revanche là où la date est toujours proche : celle d'une note (§5.3) et les bornes d'un rapport (§5.4), où trois listes coûteraient un geste de plus. Seul le niveau scolaire est facultatif. Il n'y a plus de blocs repliables : la fiche tient sur un écran, et changer le type d'accueil pour `inactif` est ce qui sort l'enfant du tableau de bord.

Deux actions, en barre basse, **sur le journal seulement** : **Écrire ou dicter** et **Générer un rapport**, côte à côte. Écrire et dicter ne font qu'un bouton — les deux ouvraient le même écran, où la dictée est de toute façon à portée de pouce. Sur la fiche, la barre recouvrirait les champs qu'on est en train de modifier pour proposer d'écrire ailleurs : elle n'y est pas.

Le tableau de bord garde son bouton **Dicter une note** (§5.1) : c'est le seul chemin qui annonce une dictée avant la saisie, et donc le seul qui marque d'office la note comme à relire.

### 5.3 Saisie d'une note
Un seul écran pour clavier et dictée, différence uniquement dans l'état initial.
- **Date et heure sur une seule ligne**, pré-remplies à l'instant de l'ouverture — ou au jour désigné au calendrier, quand on vient de là (§5.2). Pas de raccourcis « aujourd'hui » / « hier » : ils prenaient une ligne de plus pour deux valeurs que le sélecteur de date donne déjà.
- **Pas de choix de catégorie.** Elle reste au modèle du §4, figée sur `observation` : ce qu'elle annonçait se lit déjà dans le texte de la note, et un formulaire de plus à chaque saisie coûtait plus qu'il ne rendait.
- Zone de texte **basse par défaut**, pour que les boutons restent visibles sans défiler, et qui grandit à la frappe jusqu'à la moitié de l'écran.
- Enregistrement automatique en brouillon local à chaque frappe : rien ne doit pouvoir se perdre si elle est interrompue.

### 5.4 Génération du rapport
1. **Période** — deux champs de date sur une ligne, **la journée en cours par défaut**. C'est la période sur laquelle un rapport se rédige le plus souvent, et une période large fait relire des notes déjà reprises. Les raccourcis (mois écoulé, trimestre, depuis le dernier rapport) ont été retirés : trois boutons pour des valeurs que les deux champs donnent directement.
2. **Notes** — la liste des notes de la période, décochables une à une. Une note **déjà reprise dans un rapport précédent** porte un macaron « déjà utilisée » et part **décochée** : c'est ce qui évite de la redire d'un rapport à l'autre. Plus de filtre par catégorie, qui ne se choisit plus (§5.3).
3. **Aperçu de l'envoi** — un écran qui rappelle ce qui a été masqué et n'affiche rien d'autre. Le détail s'ouvre **en modale** depuis cet avertissement : consigne donnée au modèle, message composé depuis les notes, charge utile transmise. Il occupait tout l'écran alors qu'on ne le relit pas à chaque rapport ; l'exigence du §6.3 tient tant qu'il reste consultable, en un geste, avant l'envoi.
4. **Génération** — appel IA, indicateur de progression honnête.
5. **Relecture** — éditeur markdown côté à côte avec les notes sources, pour vérifier chaque affirmation.
6. **Export** — `.docx` (principal) et `.pdf`. Nom de fichier : `Rapport_Prenom_2026-06.docx`.

Le bouton **Rédiger avec l'IA** occupe une barre fixe en bas d'écran. **« N rapports précédents »** ouvre la liste de tous ceux déjà rédigés pour cet enfant, du plus récent au plus ancien ; en ouvrir un le rouvre en relecture, sans rien envoyer. C'est le seul écran du §5.4 qui fonctionne encore passerelle injoignable.

Chaque génération enregistre son rapport depuis le début, mais seul le dernier était atteignable : les précédents existaient sans que rien ne permette d'y revenir. Les notes citées sont **relues à l'ouverture**, et non figées dans le document : une note corrigée depuis se relit corrigée, en regard d'un texte qui, lui, ne bouge plus — c'est ce qu'il faut pour vérifier une affirmation.

Le mot « historique » est réservé : le §7 l'exclut du vocabulaire, où il désignerait le journal des notes.

### 5.5 Réglages
Phrase secrète, état de la synchronisation, sauvegarde chiffrée exportable en fichier, suppression d'un enfant et de ses données, **tout effacer** (§6.1), restauration. Et une note en clair expliquant ce qui sort de l'appareil et quand (§2.1).

---

## 6. Fonctionnalités clés

### 6.1 Synchronisation chiffrée

Le volume est minuscule (six enfants, quelques milliers de notes). Inutile d'optimiser.

- Chaque `Enfant` et `Note` est sérialisé, chiffré en AES-GCM côté client, puis stocké en base sous la forme `{ id, updated_at, deleted_at, ciphertext, iv }`.
- Le serveur ne voit jamais un champ métier. Aucune requête serveur sur le contenu.
- Synchronisation : à l'ouverture, puis toutes les 60 secondes si en ligne. Résolution de conflit au dernier écrit gagnant, sur `modifieLe`.
- **Deux horloges, deux rôles.** `modifieLe` vient de l'appareil qui a écrit et sert à **trancher** les conflits ; `recuLe` vient du serveur et sert à **paginer** ce qu'un appareil n'a pas encore vu. Les confondre perdait des notes définitivement : un appareil qui écrit hors ligne le matin et pousse le soir porte une date déjà dépassée par le curseur des autres, et ce curseur ne redescend jamais.
- **Un jeton refusé se remplace tout seul.** Un jeton ne périme pas, mais il disparaît quand un autre appareil se déconnecte. L'appareil redemande alors une session — une seule fois tant qu'aucune passe n'a abouti — à partir de l'identifiant et du secret dérivé, conservés sous la même case « rester connectée sur cet appareil » que la clé de chiffrement. Sans eux, l'écran demande la phrase. La phrase, elle, n'est jamais écrite nulle part.
- **Rejoindre ou créer un compte remet tout le contenu local en file d'envoi.** Après une première synchronisation, plus rien n'est en attente : sans cette remise à zéro, un appareil qui change de compte garde ses notes pour lui et le nouveau compte reste vide sans que rien ne le signale. Un simple déverrouillage, lui, retrouve le compte qu'il vient de quitter et n'a rien à repousser.
- **Les suppressions sont des pierres tombales.** Un enregistrement supprimé garde sa ligne avec `deleted_at` renseigné et un `ciphertext` vide. Sans cela, un enfant supprimé sur l'appareil réapparaît à la synchronisation suivante.
- La clé est dérivée de la phrase secrète par PBKDF2 (≥ 300 000 itérations), conservée en mémoire pour la session et dans IndexedDB uniquement si l'utilisatrice coche « rester connectée sur cet appareil ». La dérivation s'exécute dans un Web Worker : à 300 000 itérations elle bloque le thread principal près d'une seconde sur mobile.
- **La phrase est tirée au sort, jamais choisie.** Sept mots d'une liste figée de 512, soit 63 bits. Elle est affichée **une seule fois**, au moment où les données partent en ligne, pour être notée. Une phrase inventée par un humain est ce qui casse en pratique la promesse du §2 : on ne laisse donc pas le choix. Les mots sont français, sans accent ni trait d'union — la phrase se recopie à la main sur un second appareil.
- **Une phrase, un compte.** Le serveur en héberge plusieurs. Pour savoir duquel il s'agit avant de vérifier quoi que ce soit — rehacher le secret d'authentification contre chaque compte coûterait deux cent mille itérations par ligne — la phrase dérive une **troisième** valeur : `identifiant = HKDF(master, "id")`. Elle circule en clair et n'ouvre rien : c'est le secret d'authentification, dont elle est indépendante, qui ouvre la session. Toutes les données sont cloisonnées par cet identifiant, et l'identifiant vient toujours du **jeton présenté**, jamais du corps de la requête : un jeton n'ouvre que le compte pour lequel il a été émis.
- **La phrase est l'identité du compte.** Le sel n'est plus tiré au sort mais dérivé de la phrase (`SHA-256("maisonnee:sel:v1" || phrase)`), ce qui permet à un appareil qui ne sait rien de retrouver la même clé. Un sel sert à empêcher qu'une table précalculée attaque d'un coup toutes les phrases faibles d'un service ; ici personne ne peut en choisir une faible, et précalculer ne mène nulle part. C'est ce qui rend la reprise possible sans que le serveur détienne quoi que ce soit.
- **Reprendre sur un autre appareil** : entrer la phrase, la synchronisation fait le reste. La saisie absorbe la casse, les accents et les espaces en trop, et vérifie la forme (sept mots de la liste) avant de lancer la dérivation.
- **Une seule phrase secrète, trois valeurs dérivées.** Le serveur a besoin d'un secret pour authentifier, mais la phrase ne doit jamais partir. On dérive `master = PBKDF2(phrase, sel, 300k)`, puis `clé_chiffrement = HKDF(master, "enc")`, `mot_de_passe_auth = HKDF(master, "auth")` et `identifiant = HKDF(master, "id")`. La clé ne sort jamais ; le serveur reçoit les deux autres, dont aucun ne permet de remonter à la phrase ni de retrouver les autres.
- **Prévoir explicitement le cas de la phrase secrète oubliée** : les données sont irrécupérables. L'interface doit le dire clairement au moment où la phrase est créée, et proposer l'export d'une sauvegarde.
- **Tout effacer**, en deux gestes distincts, jamais confondus (§5.5) : *effacer cet appareil* vide fiches, notes, rapports et phrase d'ici en laissant le miroir debout — réentrer la phrase ailleurs ramène tout ; *tout effacer, partout* détruit aussi le miroir (`DELETE /api/compte`), et plus rien n'est récupérable. Le second n'est proposé que si une synchronisation est active, et n'efface rien localement tant que le serveur n'a pas confirmé : vider ici pendant que le miroir reste debout perdrait la seule copie encore lisible. Les deux demandent de recopier un mot — une case à cocher se coche par réflexe.

### 6.2 Dictée

Trois voies, par ordre de préférence, décidées à l'exécution :

1. **Reconnaissance locale** — si `SpeechRecognition.available({ langs: ['fr-FR'], processLocally: true })` répond favorablement (Chrome 139+), on l'utilise. Ni l'audio ni la transcription ne quittent l'appareil.
2. **Transcription par le serveur de l'utilisatrice** — sinon, le navigateur enregistre (MediaRecorder) et envoie l'audio à un service Whisper de la même infrastructure. C'est **la seule voie qui fonctionne dans Firefox**, qui n'a jamais livré la Web Speech API, et sur la plupart des Android. L'audio y transite et disparaît ; il n'est écrit sur aucun disque.
3. **Micro du clavier** — quand le navigateur ne sait rien faire d'autre : ouvrir directement la zone de texte avec le focus, et afficher une consigne d'une ligne. La dictée native iOS est excellente en français et s'exécute sur l'appareil — c'est un repli parfaitement acceptable, pas une dégradation.

**La reconnaissance en ligne d'un éditeur de navigateur n'est jamais utilisée.** Il n'existe aucun chemin de repli vers elle : un test échoue si on en introduit un.

Aucun fichier audio n'est conservé, ni sur l'appareil ni sur le serveur. L'audio ne fait que traverser, le temps d'être transcrit.

Une note dictée est marquée `brouillon: true` jusqu'à relecture, et signalée comme telle dans le journal.

### 6.3 Pseudonymisation — module critique

Fichier dédié, testé unitairement, appelé sans exception avant tout appel réseau vers l'IA.

```ts
type Pseudonymiseur = {
  masquer(texte: string, enfant: Enfant): { texte: string; table: Map<string, string> };
  demasquer(texte: string, table: Map<string, string>): string;
};
```

Remplacements, avant envoi :
- prénom et initiale de l'enfant → `[ENFANT]`
- termes libres déclarés par l'utilisatrice pour cet enfant → `[AUTRE_1]`, `[AUTRE_2]`…
- toute occurrence de ces valeurs dans le corps des notes, casse et accents insensibles

Le remplacement inverse s'applique **localement** sur la réponse reçue. Écrire un test qui échoue si un prénom d'enfant apparaît dans le corps de requête sortant.

**Consigne et message ont une seule source.** `partage/consigne.ts` est importé par le service `api`, qui compose l'appel, **et** par le client, qui affiche le prompt avant l'envoi. Recopier la consigne côté écran l'aurait laissée diverger du texte réellement transmis, et un aperçu qui ment est pire que pas d'aperçu.

**Limite à assumer et à afficher.** Le module ne masque que les valeurs qu'il connaît. Un prénom de frère, un nom de voisin ou un lieu-dit écrits en texte libre dans une note passeront. D'où deux garde-fous : la liste de termes libres par enfant, et l'écran d'aperçu du §5.4 qui montre la charge utile réelle avant l'envoi.

Cette limite s'est élargie avec la fiche. Tant qu'elle portait le référent ASE, le service placeur, l'établissement et le médecin, ces quatre valeurs alimentaient le masquage sans que personne ait à les saisir : les jetons `[REFERENT]`, `[SERVICE]`, `[ETABLISSEMENT]` et `[MEDECIN]` venaient du §4. La fiche réduite à l'identité ne les connaît plus, et **le prénom est désormais la seule valeur que le modèle fournit**. Les termes libres deviennent le mécanisme principal, et non plus l'appoint — or **aucun écran ne permet encore de les saisir** : c'est le prochain chantier du §6.3, et jusque-là l'écran d'aperçu est le seul rempart entre une note nommant un médecin et la passerelle.

### 6.4 Génération du rapport

Un seul chemin : la rédaction par la passerelle.

**Rédiger avec l'IA.** Les notes pseudonymisées (§6.3) sont envoyées à la passerelle OmniRoute, qui rédige le brouillon. Le chemin est contraint : un écran d'aperçu montre la charge utile réelle avant tout envoi, l'envoi est refusé si une identité y subsiste, et les identités sont restituées **localement** sur la réponse. La clé d'API n'existe que dans l'environnement du service `api`. Le modèle est configurable par `OMNIROUTE_MODELE` ; par défaut `ollama/qwen3.8:latest`, servi par l'Ollama de la même infrastructure, avec `OMNIROUTE_EFFORT` à `medium`. Un modèle qui refuse l'effort ne fait pas échouer le rapport : le service rejoue sans. Une génération de trimestre demande quelques secondes.

**L'assemblage local sans IA a été retiré** une fois la passerelle en service. Il rangeait les notes dans les rubriques ci-dessous et les citait telles quelles, sans qu'aucune phrase soit produite par une machine ; il servait aussi de repli hors ligne. Ce que le §2 demandait de ce côté-là tient désormais au seul bouton **Dernier rapport** (§5.4), qui rouvre le document enregistré sans rien envoyer. **Générer un rapport sans réseau n'est plus possible.**

Une rubrique qu'aucune note n'alimente n'est pas remplie de généralités. Le brouillon rédigé par l'IA reste un brouillon : la relecture côte à côte avec les notes sources (§5.4) n'est pas facultative, et un brouillon tronqué est signalé comme tel plutôt que donné pour complet.

Structure fixe : **Santé — Scolarité — Développement et comportement — Socialisation — Relations familiales — Autonomie — Synthèse et perspectives**.

La correspondance entre catégories et rubriques n'opère plus : la catégorie ne se choisissant plus (§4), toute note récente vaut `observation`. C'est au modèle, et à lui seul, de répartir les notes dans les rubriques à partir de leur texte — ce que la consigne du service `api` lui demande. Les notes antérieures gardent la catégorie qu'elles portaient.

Chaque note est datée, heure comprise quand elle en porte une, et le registre reste celui de ses propres notes : factuel, descriptif, non interprétatif — puisque c'est son texte.

---

## 7. Direction visuelle

L'application se consulte dans une cuisine, entre deux gestes, souvent d'une main. **Lisibilité et taille des cibles priment sur tout le reste.**

**La marque** — le dessin de la maisonnée — accompagne le titre du tableau de bord. Elle est **plus haute que large** et s'affiche telle quelle : l'inscrire dans un carré lui ajoutait un cinquième de largeur en vide. Sa pastille claire est assumée, y compris en thème sombre : le dessin est à l'encre, transparent il disparaîtrait.

**Métaphore directrice : l'intercalaire de classeur.** Chaque enfant possède une couleur qui l'accompagne partout — languette sur sa carte, bande latérale sur ses notes, filet en tête de sa fiche. C'est le seul repère nécessaire pour savoir où l'on se trouve : ni titre à lire, ni icône à décoder. C'est l'élément signature, tout le reste doit rester sobre.

- **Palette** — fond papier `#FAF8F5`, encre `#1C2A38`, gris de service `#687284`, alerte discrète `#8B5E34`. (Le gris était `#6B7688` ; mesuré à 4,33:1 sur le papier, sous le seuil de 4,5 exigé pour du texte courant, il a été assombri au minimum nécessaire à teinte et saturation identiques.) Six couleurs d'enfant nettement distinctes même côte à côte : `#2E6B5E`, `#7A4A7C`, `#B5563F`, `#3B5FA8`, `#8A7220`, `#4A6572`.
- **Typographie** — **Atkinson Hyperlegible** pour l'interface : dessinée pour la lisibilité en conditions difficiles, exactement le cas d'usage. **Source Serif 4** uniquement pour l'aperçu du rapport, qui doit ressembler à un document, pas à un écran. Polices auto-hébergées.
- **Cibles tactiles** — 48 px minimum, 56 px pour les trois actions principales.
- **Mouvement** — transitions de 150 ms sur les changements d'écran, rien d'autre. `prefers-reduced-motion` respecté.
- **Écrans vides** — une phrase et un bouton. « Aucune note pour Lucas cette semaine. » + « Dicter une note ».
- **Erreurs** — dire ce qui s'est passé et quoi faire. « Synchronisation impossible, vos notes sont enregistrées sur cet appareil. Nouvelle tentative dans une minute. »
- **Ne pas redessiner ce que la plateforme offre.** Le bouton « Retour » en tête d'écran prenait une ligne sur chaque écran pour doubler le geste de retour du système. Il ne s'affiche plus sur un appareil tactile, où ce geste existe — Android comme iOS en navigateur. Il reste sur ordinateur, où rien ne le remplace, en particulier en application installée. La règle porte sur le **pointeur** et non sur la largeur : une fenêtre étroite sur ordinateur n'a pas plus de geste de retour qu'une large, et brancher une souris sur une tablette fait réapparaître le bouton.

  Une exception, traitée en JavaScript parce que la CSS ne peut pas la voir : une application **installée depuis Safari** tourne sans barre d'outils *et* sans geste de retour. Le bouton y reste, sans quoi ses écrans seraient sans issue.
- **Un retour au tableau de bord en haut à droite**, sur tous les écrans sauf lui-même. Le retour du système remonte d'un cran : depuis une note, revenir au point de départ demandait autant de gestes qu'on en avait faits pour y arriver. Il porte le nom de l'application plutôt que « Accueil », déjà pris par le type d'accueil et les enfants accueillis.

Vocabulaire de l'interface, à tenir partout : *note*, *journal*, *fiche*, *rapport*, *dicter*, *écrire*. Jamais *entrée*, *enregistrement*, *item*, *log*.

---

## 8. Plan d'exécution

Livrer et faire valider phase par phase. Ne pas commencer une phase avant que la précédente ne tourne.

**Phase 0** — `docker-compose.yml`, `Dockerfile`, `Caddyfile`, `.dockerignore`, `.env.example`. Projet Vite + React + TS + Tailwind, PWA, polices auto-hébergées, schéma Dexie, jeu de données de démonstration (trois enfants fictifs, une trentaine de notes). **Critère de validation : un `git clone` suivi de `docker compose up` donne l'application dans le navigateur, avec rechargement à chaud vérifié.**

**Phase 1** — Tableau de bord, fiche enfant, création et édition d'enfant. Tout en local. Pas de sync, pas d'IA.

**Phase 2** — Notes : création clavier, journal, filtres, édition, suppression. Puis dictée avec ses trois voies et l'écran de consentement.

**Phase 3** — Pseudonymiseur avec ses tests, micro-API (`db` + `api`), proxy IA, aperçu de l'envoi, génération de rapport, éditeur de relecture, export `.docx` et `.pdf`.

**Phase 4** — Chiffrement client, synchronisation, phrase secrète, sauvegarde exportable.

**L'application démarre vide.** Il n'y a plus de jeu de démonstration : le premier écran qu'une utilisatrice voit est celui qu'elle verra vraiment, un tableau de bord sans enfant et le bouton pour en ajouter un. Les trois enfants fictifs et leurs notes ont rejoint `src/tests/donneesDeTest.ts`, que seuls les tests importent.

**Phase 5** — Fonctionnement hors ligne complet, installation PWA, passe d'accessibilité (focus clavier visible, contrastes, lecteur d'écran), test réel sur iPhone et sur Android. Image de production construite et déployée sur le serveur de l'utilisatrice, HTTPS actif — sans quoi ni la dictée ni l'installation PWA ne fonctionneront sur son téléphone.

---

## 9. À ne pas faire

- Pas de rôles, d'invitations, de partage entre comptes. Plusieurs comptes cohabitent sur un serveur, mais aucun ne voit les autres.
- Pas de service tiers managé pour les données. Tout est auto-hébergé.
- Pas de notifications push ni de rappels : elle en reçoit assez.
- Pas de tableau de bord statistique. Compter les incidents d'un enfant placé n'aide personne.
- Pas de score, de série, de badge, d'encouragement automatique.
- Pas de stockage du nom de famille complet.
- Pas d'enregistrement audio conservé.
- Pas de clé d'API côté client, y compris « temporairement pour tester ».
- Pas de commande du projet qui suppose Node ou npm installés sur la machine hôte.
- Pas de secret dans une image, un `ARG` de build ou un fichier versionné.
- Pas de rapport présenté comme définitif : le mot « brouillon » figure sur le document généré.
- Pas d'envoi vers l'IA sans passage par le pseudonymiseur, et sans écran d'aperçu.

---

## Journal des décisions

Écarts assumés par rapport à la première rédaction du brief.

| Point | Rédaction initiale | Décision retenue | Motif |
|---|---|---|---|
| Backend | Supabase managé, Francfort | Postgres + micro-API auto-hébergés | Le serveur ne voit que des blobs chiffrés : RLS, PostgREST, realtime et storage n'ont rien à opérer. Deux conteneurs au lieu de dix. |
| Dictée | Web Speech si disponible | Local d'abord, cloud avec consentement explicite, micro du clavier en repli | La Web Speech API transmet l'audio aux serveurs du navigateur par défaut, ce qui contredit le §2. Le mode local (Chrome 139+) lève le conflit quand il est disponible. |
| Backend en phase 0 | Service compose dès la phase 0 | Profil compose, mis au point en phase 3 | Le critère de validation de la phase 0 ne porte que sur l'application dans le navigateur. |
| Modèle IA | `claude-sonnet-4-6` | `ollama/qwen3.8:latest` via OmniRoute, effort `medium` | Modèle local, sans limite d'usage ni dépendance à un compte tiers — les familles `claude/*` et `chatgpt-web/*` se sont révélées indisponibles à la clé. `mistral:7b`, essayé d'abord, ne tient pas le §6.4 : sur la consigne réelle il a renommé des rubriques, rempli de « Pas de note disponible » celles qu'il fallait omettre, fusionné deux personnes d'une apposition, ajouté un fait absent des notes, et laissé tomber les jetons `[ENFANT]` une fois sur quatre — ce dernier point rendant la restitution locale inopérante. `qwen3.8` rend les sept rubriques, omet celles sans notes et conserve les jetons. |
| Voie 2 de la dictée | Reconnaissance en ligne du navigateur, avec consentement | Transcription par un service Whisper auto-hébergé | Firefox n'a jamais livré la Web Speech API et la plupart des Android n'ont pas de modèle local : la voie 1 seule ne couvrait qu'une minorité d'appareils. L'audio sort de l'appareil mais reste dans l'infrastructure de l'utilisatrice, au lieu de partir chez l'éditeur du navigateur. |
| Phrase secrète | Implicite | Facultative, et ne commande que la synchronisation | Sans elle, l'application reste entièrement locale — ce qu'elle doit savoir faire de toute façon (§2). L'imposer aurait fait payer une phrase secrète à qui ne synchronise pas. |
| Gris de service | `#6B7688` | `#687284` | 4,33:1 sur le papier, sous le seuil de lisibilité, alors que le §7 place la lisibilité avant tout le reste. |
| Génération du rapport | Appel à un modèle, pseudonymisé | Rédaction par OmniRoute uniquement | L'assemblage local a existé le temps que la passerelle soit en service, puis a été retiré. Contrepartie assumée : plus aucun rapport ne peut être produit hors ligne, seule sa relecture le reste. |
| Catégorie de note | Choisie en un geste à chaque saisie, pastille `observation` par défaut | Plus de choix : `observation` pour toute note | Elle annonçait ce que le texte disait déjà. Le champ reste au §4 pour les rapports déjà écrits, mais le regroupement du §6.4 repose désormais entièrement sur le modèle. |
| Densité des écrans | Non spécifiée | Le moins de défilement possible | Plusieurs écrans ne tenaient pas en entier sur un téléphone. Retraits : raccourcis de date, filtres de catégorie, sélection de catégories du rapport. Le détail d'un jour du calendrier passe en modale, et les barres d'action fixes ont un fond opaque et leur hauteur réservée. |
| Fiche enfant | Six blocs repliables : identité, administratif, scolarité, santé, liens familiaux, quotidien | L'identité seule, plus le niveau scolaire | Les cinq autres blocs redemandaient par écrit ce que le journal date et raconte, et une fiche remplie à l'arrivée vieillit sans qu'on s'en aperçoive. Contrepartie assumée : le pseudonymiseur perd quatre des valeurs qu'il masquait automatiquement (§6.3). |
| Nombre de comptes | Utilisateur unique, pas de multi-comptes | Un compte par phrase secrète, plusieurs par serveur | Le besoin s'est révélé être l'usage par plusieurs personnes, chacune chez elle. Ce n'est pas de l'infrastructure d'équipe : aucun compte ne voit les autres, il n'y a ni rôle, ni invitation, ni partage. Le serveur ne sait toujours rien de ce qu'il stocke. |
| Statut d'accueil | Cinq types, plus un booléen `actif` | Quatre types, `inactif` compris | Les deux champs ne pouvaient que se contredire — un enfant « permanent » et non actif ne voulait rien dire — et il fallait en lire deux pour savoir si l'enfant est là. `sequentiel` et `pad` ne servaient pas. |
| Actions de la fiche enfant | Écrire, Dicter et Générer un rapport, depuis les deux onglets | Écrire ou dicter, et Générer un rapport, sur le journal seulement | Écrire et Dicter ouvraient le même écran. Et sur l'onglet Fiche, une barre fixe recouvrait les champs en cours de modification pour proposer d'aller écrire ailleurs. |

**Avant la mise en service réelle**, vérifier auprès de l'employeur de l'utilisatrice (département ou association) ce que sa politique autorise en matière d'outil personnel de traitement de données d'enfants confiés. Certains services imposent leur propre logiciel, et cette réponse peut changer l'usage prévu.
