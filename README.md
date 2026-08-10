# Maisonnée

Application de suivi pour assistante familiale. Capture d'observations à la voix,
puis génération d'un brouillon de rapport à partir des notes d'une période.

Le produit est décrit dans [BRIEF.md](BRIEF.md). Les conventions de code sont dans
[CLAUDE.md](CLAUDE.md).

## Démarrer

Le seul prérequis est Docker. Rien ne s'installe sur la machine hôte.

```bash
git clone <dépôt> && cd assist_fam
cp .env.example .env
docker compose up
```

Le premier démarrage construit une petite image de développement (quelques secondes),
puis l'application répond sur <http://localhost:5173>, avec rechargement à chaud.

## Commandes

Toute commande passe par le conteneur — jamais `npm` directement sur l'hôte.

```bash
docker compose exec web npm run test
docker compose exec web npm run build
docker compose exec web npm install <paquet>
```

## Image de production

```bash
docker build -t maisonnee .
docker run --rm -p 8080:80 maisonnee
```

L'image finale ne contient que les fichiers statiques et Caddy : ni Node, ni sources,
ni `node_modules`, ni secret.
