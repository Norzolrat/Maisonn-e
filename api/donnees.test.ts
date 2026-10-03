/**
 * Tests du serveur — lancés contre une base **jetable**, jamais celle en service.
 *
 *   docker compose --profile backend run --rm api deno test --allow-net --allow-env
 *
 * La base est créée puis détruite à chaque exécution, et `donnees.ts` n'est
 * importé qu'après : son client Postgres se construit à l'import, il doit donc
 * pointer sur la base d'essai avant que le module existe. C'est la raison de
 * l'import dynamique plus bas, qui sans cela serait une bizarrerie.
 *
 * Ces tests n'existaient pas, et c'est ce qui a laissé passer deux défauts que
 * le client ne pouvait pas voir : la pagination sur la mauvaise horloge, et une
 * adoption de compte hérité sans borne.
 */

import { assert, assertEquals, assertFalse } from 'jsr:@std/assert@^1.0.0'
import postgres from 'npm:postgres@^3.4.7'

const BASE_ESSAI = 'maisonnee_essai'

// Tout se déduit de `DATABASE_URL` : c'est la seule variable que le service
// reçoit, et la reconstruire à partir de `POSTGRES_USER` et consorts marcherait
// seulement tant que personne n'a changé les valeurs par défaut.
const configuree = Deno.env.get('DATABASE_URL')
if (!configuree) throw new Error('DATABASE_URL manquante : lancez ces tests via docker compose.')

function versBase(nom: string): string {
  const url = new URL(configuree!)
  url.pathname = `/${nom}`
  return url.toString()
}

// `postgres` est la base de service : on ne peut pas créer une base depuis
// celle qu'on est en train de remplacer.
const administration = postgres(versBase('postgres'), { max: 1, onnotice: () => {} })
await administration`drop database if exists ${administration.unsafe(BASE_ESSAI)}`
await administration`create database ${administration.unsafe(BASE_ESSAI)}`
await administration.end()

Deno.env.set('DATABASE_URL', versBase(BASE_ESSAI))

const {
  creerCompte,
  depuis,
  enregistrer,
  horodatageServeur,
  preparerSchema,
  sql,
  verifierCompte,
} = await import('./donnees.ts')

await preparerSchema()

/** Un identifiant neuf par test : aucun ne marche sur les plates-bandes d'un autre. */
function identifiantNeuf(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))]
    .map((o) => o.toString(16).padStart(2, '0'))
    .join('')
}

function enveloppe(id: string, modifieLe: string, supprimeLe: string | null = null) {
  return { id, type: 'notes', modifieLe, supprimeLe, ciphertext: 'AAAA', iv: 'BBBB' }
}

Deno.test('rend une note écrite hors ligne, antérieure au curseur', async () => {
  const compte = identifiantNeuf()

  // L'autre appareil a synchronisé : son curseur porte l'heure du serveur.
  const curseur = await horodatageServeur()

  // Celui-ci écrivait hors ligne depuis une heure et pousse maintenant. Sa date
  // de modification est donc déjà dépassée par le curseur de l'autre.
  const horsLigne = new Date(Date.parse(curseur) - 3_600_000).toISOString()
  await enregistrer(compte, [enveloppe('notes:hors-ligne', horsLigne)])

  const recus = await depuis(compte, curseur)
  assertEquals(recus.map((e) => e.id), ['notes:hors-ligne'])
})

Deno.test('ne rend pas deux fois ce qui n’a pas bougé', async () => {
  const compte = identifiantNeuf()
  await enregistrer(compte, [enveloppe('notes:a', new Date().toISOString())])

  const apres = await horodatageServeur()
  // La marge de cinq secondes rend la note une fois de plus ; au-delà, plus rien.
  const bienApres = new Date(Date.parse(apres) + 10_000).toISOString()
  assertEquals(await depuis(compte, bienApres), [])
})

Deno.test('dernier écrit gagnant : une version plus ancienne n’écrase rien', async () => {
  const compte = identifiantNeuf()
  const recent = '2026-08-10T12:00:00.000Z'
  const ancien = '2026-08-10T08:00:00.000Z'

  await enregistrer(compte, [{ ...enveloppe('notes:b', recent), ciphertext: 'RECENT' }])
  await enregistrer(compte, [{ ...enveloppe('notes:b', ancien), ciphertext: 'ANCIEN' }])

  const [ligne] = await depuis(compte, null)
  assertEquals(ligne.ciphertext, 'RECENT')
  assertEquals(ligne.modifieLe, recent)
})

Deno.test('la pierre tombale se propage', async () => {
  const compte = identifiantNeuf()
  await enregistrer(compte, [enveloppe('notes:c', '2026-08-10T08:00:00.000Z')])
  await enregistrer(compte, [
    enveloppe('notes:c', '2026-08-10T12:00:00.000Z', '2026-08-10T12:00:00.000Z'),
  ])

  const [ligne] = await depuis(compte, null)
  assert(ligne.supprimeLe !== null, 'la suppression doit survivre au passage par le serveur')
})

Deno.test('un compte ne voit jamais les enregistrements d’un autre', async () => {
  const mien = identifiantNeuf()
  const autre = identifiantNeuf()
  await enregistrer(mien, [enveloppe('notes:partage', new Date().toISOString())])

  assertEquals(await depuis(autre, null), [])
})

Deno.test('adoption : refusée quand plusieurs comptes hérités cohabitent', async () => {
  // Deux comptes d'avant le multi-compte, donc sans identifiant. Rien ne dit
  // lequel possède les enregistrements orphelins : deviner serait irréversible.
  const secret = 'c'.repeat(64)
  await creerCompte(identifiantNeuf(), secret)
  await creerCompte(identifiantNeuf(), secret)
  await sql`update compte set identifiant = null`

  assertFalse(await verifierCompte(identifiantNeuf(), secret))

  // Un seul hérité : l'adoption redevient possible, et sans ambiguïté.
  await sql`delete from compte where id = (select min(id) from compte)`
  const revendique = identifiantNeuf()
  assert(await verifierCompte(revendique, secret), 'le propriétaire doit pouvoir adopter')

  const [ligne] = await sql<{ identifiant: string }[]>`select identifiant from compte`
  assertEquals(ligne.identifiant, revendique)
})

globalThis.addEventListener('unload', () => void sql.end())
