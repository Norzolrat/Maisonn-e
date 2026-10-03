/**
 * Accès Postgres et authentification.
 *
 * Le serveur ne stocke que des blocs opaques : `{ id, type, modifie_le,
 * supprime_le, ciphertext, iv }`. Aucun champ métier, aucune requête sur le
 * contenu — c'est ce qui rend le §2 tenable même si la machine est compromise.
 */

import postgres from 'npm:postgres@^3.4.7'

const url =
  Deno.env.get('DATABASE_URL') ??
  `postgres://${Deno.env.get('POSTGRES_USER') ?? 'maisonnee'}:${
    Deno.env.get('POSTGRES_PASSWORD') ?? ''
  }@db:5432/${Deno.env.get('POSTGRES_DB') ?? 'maisonnee'}`

export const sql = postgres(url, { max: 4, onnotice: () => {} })

/**
 * Plusieurs comptes cohabitent, chacun désigné par l'identifiant dérivé de sa
 * phrase (§6.1). Le serveur ne sait rien d'autre d'eux : ni qui, ni combien de
 * personnes, ni ce que contiennent leurs enregistrements.
 *
 * Le schéma a d'abord été mono-compte — `compte(id int check (id = 1))` — et la
 * migration ci-dessous relâche cette contrainte **sans rien détruire**. Le
 * compte déjà en place n'a pas d'identifiant, et le serveur ne peut pas le
 * calculer : il faut la phrase, qu'il n'a jamais vue. Il l'adoptera donc à la
 * première connexion de son propriétaire, qui la prouve en présentant le secret
 * d'authentification — voir `verifierCompte`.
 */
export async function preparerSchema(): Promise<void> {
  await sql`
    create table if not exists compte (
      id int primary key default 1 check (id = 1),
      hachage text not null,
      sel text not null,
      cree_le timestamptz not null default now()
    )
  `
  await sql`
    create table if not exists jeton (
      valeur text primary key,
      cree_le timestamptz not null default now()
    )
  `
  await sql`
    create table if not exists enregistrement (
      id text primary key,
      type text not null,
      modifie_le timestamptz not null,
      supprime_le timestamptz,
      ciphertext text not null,
      iv text not null
    )
  `
  await sql`create index if not exists enregistrement_modifie_le on enregistrement (modifie_le)`

  // ── Passage au multi-compte ───────────────────────────────────────────────
  // Écrit en `add column if not exists` plutôt qu'en table neuve : la base d'une
  // utilisatrice qui a déjà synchronisé doit traverser la mise à jour intacte.
  await sql`alter table compte add column if not exists identifiant text`
  await sql`create unique index if not exists compte_identifiant on compte (identifiant)`
  // `id` perd sa contrainte à 1 et son rôle de clé : c'est l'identifiant qui
  // désigne un compte. La colonne reste, en séquence, pour ne pas avoir à
  // recréer la table sous les lignes existantes.
  await sql`alter table compte drop constraint if exists compte_id_check`
  await sql`create sequence if not exists compte_id_seq owned by compte.id`
  await sql`select setval('compte_id_seq', greatest(1, coalesce((select max(id) from compte), 1)))`
  await sql`alter table compte alter column id set default nextval('compte_id_seq')`

  await sql`alter table jeton add column if not exists compte_id text`
  await sql`alter table enregistrement add column if not exists compte_id text`
  // Un identifiant d'enregistrement n'est unique que **dans** un compte : deux
  // comptes peuvent porter le même `notes:<uuid>` sans se marcher dessus.
  await sql`alter table enregistrement drop constraint if exists enregistrement_pkey`
  await sql`
    create unique index if not exists enregistrement_compte_id
    on enregistrement (compte_id, id)
  `
  await sql`create index if not exists jeton_compte on jeton (compte_id)`

  // ── Séparation des deux horloges ──────────────────────────────────────────
  // `modifie_le` vient de l'appareil qui a écrit et sert à trancher les
  // conflits ; `recu_le` vient du serveur et sert à paginer. Les confondre
  // perdait des notes : un appareil qui écrit hors ligne le matin et pousse le
  // soir porte une date antérieure au curseur des autres, qui ne redescend
  // jamais — sa note leur restait invisible pour toujours.
  //
  // Les lignes déjà en base prennent `now()` : chaque appareil retire donc tout
  // une fois après la mise à jour. C'est voulu — c'est ce qui rattrape ce que
  // les curseurs avaient déjà sauté.
  await sql`
    alter table enregistrement add column if not exists recu_le timestamptz not null default now()
  `
  await sql`
    create index if not exists enregistrement_compte_recu on enregistrement (compte_id, recu_le)
  `
}

// ── Authentification ────────────────────────────────────────────────────────
// Le client n'envoie jamais sa phrase secrète, mais un secret dérivé (§6.1).
// On le rehache ici : une copie de la base ne doit pas suffire à se connecter.

const ITERATIONS_SERVEUR = 200_000

async function hacher(secret: string, sel: Uint8Array): Promise<string> {
  const materiel = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    // `as BufferSource` comme dans `src/lib/crypto.ts` : le type de `Uint8Array`
    // laisse passer un `SharedArrayBuffer`, que la Web Crypto n'accepte pas.
    { name: 'PBKDF2', salt: sel as BufferSource, iterations: ITERATIONS_SERVEUR, hash: 'SHA-256' },
    materiel,
    256,
  )
  return [...new Uint8Array(bits)].map((o) => o.toString(16).padStart(2, '0')).join('')
}

function hexaVersOctets(hexa: string): Uint8Array {
  const octets = new Uint8Array(hexa.length / 2)
  for (let i = 0; i < octets.length; i += 1) octets[i] = parseInt(hexa.slice(i * 2, i * 2 + 2), 16)
  return octets
}

/** Comparaison à durée constante : sinon le temps de réponse trahit le préfixe correct. */
function egaliteConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let i = 0; i < a.length; i += 1) difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return difference === 0
}

export async function compteExiste(identifiant: string): Promise<boolean> {
  const lignes = await sql`select 1 from compte where identifiant = ${identifiant}`
  return lignes.length > 0
}

export async function creerCompte(identifiant: string, motDePasseAuth: string): Promise<void> {
  const sel = crypto.getRandomValues(new Uint8Array(16))
  const hachage = await hacher(motDePasseAuth, sel)
  const selHexa = [...sel].map((o) => o.toString(16).padStart(2, '0')).join('')
  await sql`
    insert into compte (identifiant, hachage, sel) values (${identifiant}, ${hachage}, ${selHexa})
  `
}

/**
 * Vérifie qu'une phrase ouvre bien ce compte, et rend son identifiant.
 *
 * Deux chemins, et le second n'existe que le temps d'une migration :
 *
 *  1. le compte est trouvé par son identifiant, on compare les hachages ;
 *  2. aucun compte ne porte cet identifiant, mais il en reste un **sans**
 *     identifiant — l'unique compte d'avant le multi-compte. Le serveur ne peut
 *     pas calculer le sien, faute de connaître la phrase ; en revanche, celui
 *     qui présente le bon secret d'authentification en est le propriétaire. Le
 *     compte adopte alors l'identifiant présenté, et ses enregistrements le
 *     suivent. Une fois adopté, ce chemin ne se représente plus.
 */
export async function verifierCompte(
  identifiant: string,
  motDePasseAuth: string,
): Promise<boolean> {
  const lignes = await sql<{ hachage: string; sel: string }[]>`
    select hachage, sel from compte where identifiant = ${identifiant}
  `
  const compte = lignes[0]
  if (compte) {
    const attendu = await hacher(motDePasseAuth, hexaVersOctets(compte.sel))
    return egaliteConstante(attendu, compte.hachage)
  }

  return await adopterLeCompteHerite(identifiant, motDePasseAuth)
}

/**
 * L'adoption proprement dite, et son garde-fou.
 *
 * Elle réclame les enregistrements et jetons restés sans compte. Ces lignes-là
 * ne portent aucun lien vers `compte.id` — c'est précisément l'information que
 * la migration n'avait pas — donc rien ne permet de dire lesquelles appartenaient
 * à quel compte hérité. Tant qu'il n'y en a qu'un, la question ne se pose pas et
 * la réponse est certaine.
 *
 * S'il y en avait plusieurs, on refuse plutôt que de deviner : donner à l'un les
 * données d'un autre serait pire que ne rien adopter du tout, et irréversible.
 */
async function adopterLeCompteHerite(
  identifiant: string,
  motDePasseAuth: string,
): Promise<boolean> {
  const lignes = await sql<{ id: number; hachage: string; sel: string }[]>`
    select id, hachage, sel from compte where identifiant is null order by id
  `
  if (lignes.length > 1) {
    console.error(
      `Adoption refusée : ${lignes.length} comptes sans identifiant, impossible de savoir à qui sont les orphelins.`,
    )
    return false
  }

  const herite = lignes[0]
  if (!herite) return false

  const attendu = await hacher(motDePasseAuth, hexaVersOctets(herite.sel))
  if (!egaliteConstante(attendu, herite.hachage)) return false

  await sql.begin(async (tx) => {
    await tx`update compte set identifiant = ${identifiant} where id = ${herite.id}`
    // Les enregistrements d'alors n'étaient rattachés à rien : ils le sont
    // maintenant à leur compte, qui vient de se nommer.
    await tx`update enregistrement set compte_id = ${identifiant} where compte_id is null`
    await tx`update jeton set compte_id = ${identifiant} where compte_id is null`
  })
  return true
}

export async function creerJeton(compteId: string): Promise<string> {
  const valeur = [...crypto.getRandomValues(new Uint8Array(32))]
    .map((o) => o.toString(16).padStart(2, '0'))
    .join('')
  await sql`insert into jeton (valeur, compte_id) values (${valeur}, ${compteId})`
  return valeur
}

/** Le compte que désigne un jeton, ou `null` s'il n'en désigne aucun. */
export async function compteDuJeton(valeur: string): Promise<string | null> {
  if (!/^[0-9a-f]{64}$/.test(valeur)) return null
  const lignes = await sql<{ compte_id: string | null }[]>`
    select compte_id from jeton where valeur = ${valeur}
  `
  return lignes[0]?.compte_id ?? null
}

export async function revoquerJetons(compteId: string): Promise<void> {
  await sql`delete from jeton where compte_id = ${compteId}`
}

// ── Enregistrements chiffrés ────────────────────────────────────────────────

export type Enveloppe = {
  id: string
  type: string
  modifieLe: string
  supprimeLe: string | null
  ciphertext: string
  iv: string
}

/**
 * Ce que le compte a reçu depuis un curseur, ou tout s'il n'y en a pas.
 *
 * La borne porte sur `recu_le`, l'horloge du serveur, et **jamais** sur
 * `modifie_le`, celle de l'appareil qui a écrit : deux appareils n'ont pas la
 * même heure, et une note poussée en retard porte une date déjà dépassée par le
 * curseur des autres.
 *
 * La marge de cinq secondes couvre une transaction ouverte avant l'émission du
 * curseur et validée après : sans elle, sa ligne serait sautée définitivement.
 * Les quelques doublons qu'elle produit ne coûtent rien — le client écarte déjà
 * tout ce qui n'est pas plus récent que ce qu'il a.
 */
export async function depuis(compteId: string, horodatage: string | null): Promise<Enveloppe[]> {
  const lignes = horodatage
    ? await sql`
        select id, type, modifie_le, supprime_le, ciphertext, iv
        from enregistrement
        where compte_id = ${compteId}
          and recu_le > ${horodatage}::timestamptz - interval '5 seconds'
        order by recu_le
      `
    : await sql`
        select id, type, modifie_le, supprime_le, ciphertext, iv
        from enregistrement where compte_id = ${compteId} order by recu_le
      `

  return lignes.map((l) => ({
    id: l.id as string,
    type: l.type as string,
    modifieLe: (l.modifie_le as Date).toISOString(),
    supprimeLe: l.supprime_le ? (l.supprime_le as Date).toISOString() : null,
    ciphertext: l.ciphertext as string,
    iv: l.iv as string,
  }))
}

/**
 * Dernier écrit gagnant (§6.1). La comparaison est faite par la base, dans la
 * clause `where` : une écriture concurrente plus ancienne ne peut pas écraser
 * une plus récente, même si les deux arrivent en même temps.
 */
export async function enregistrer(
  compteId: string,
  enveloppes: readonly Enveloppe[],
): Promise<void> {
  if (enveloppes.length === 0) return
  await sql.begin(async (tx) => {
    for (const e of enveloppes) {
      await tx`
        insert into enregistrement
          (compte_id, id, type, modifie_le, supprime_le, ciphertext, iv, recu_le)
        values (
          ${compteId}, ${e.id}, ${e.type}, ${e.modifieLe}, ${e.supprimeLe},
          ${e.ciphertext}, ${e.iv}, now()
        )
        on conflict (compte_id, id) do update set
          type = excluded.type,
          modifie_le = excluded.modifie_le,
          supprime_le = excluded.supprime_le,
          ciphertext = excluded.ciphertext,
          iv = excluded.iv,
          recu_le = now()
        where enregistrement.modifie_le < excluded.modifie_le
      `
    }
  })
}

/**
 * Efface un compte et tout ce qu'il porte — **le sien seulement**.
 *
 * Irréversible et voulu tel : c'est la seule façon, pour une utilisatrice qui
 * arrête, de savoir que son miroir n'existe plus. Les trois tables sont purgées
 * dans la même transaction — un compte effacé qui laisserait ses enregistrements
 * derrière lui les rendrait inaccessibles sans les supprimer, ce qui est le pire
 * des deux mondes.
 *
 * Les autres comptes du serveur ne sont pas touchés : chaque clause porte
 * l'identifiant, et il vient du jeton présenté.
 */
export async function effacerCompteEtDonnees(compteId: string): Promise<void> {
  await sql.begin(async (transaction) => {
    await transaction`delete from enregistrement where compte_id = ${compteId}`
    await transaction`delete from jeton where compte_id = ${compteId}`
    await transaction`delete from compte where identifiant = ${compteId}`
  })
}

export async function horodatageServeur(): Promise<string> {
  const lignes = await sql<{ maintenant: Date }[]>`select now() as maintenant`
  return (lignes[0]?.maintenant ?? new Date()).toISOString()
}
