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

export async function preparerSchema(): Promise<void> {
  // Un seul compte : l'application est mono-utilisatrice (§1). La contrainte le
  // dit au schéma plutôt qu'au code.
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
    { name: 'PBKDF2', salt: sel, iterations: ITERATIONS_SERVEUR, hash: 'SHA-256' },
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

export async function compteExiste(): Promise<boolean> {
  const lignes = await sql`select 1 from compte where id = 1`
  return lignes.length > 0
}

export async function creerCompte(motDePasseAuth: string): Promise<void> {
  const sel = crypto.getRandomValues(new Uint8Array(16))
  const hachage = await hacher(motDePasseAuth, sel)
  const selHexa = [...sel].map((o) => o.toString(16).padStart(2, '0')).join('')
  await sql`insert into compte (id, hachage, sel) values (1, ${hachage}, ${selHexa})`
}

export async function verifierCompte(motDePasseAuth: string): Promise<boolean> {
  const lignes = await sql<{ hachage: string; sel: string }[]>`
    select hachage, sel from compte where id = 1
  `
  const compte = lignes[0]
  if (!compte) return false
  const attendu = await hacher(motDePasseAuth, hexaVersOctets(compte.sel))
  return egaliteConstante(attendu, compte.hachage)
}

export async function creerJeton(): Promise<string> {
  const valeur = [...crypto.getRandomValues(new Uint8Array(32))]
    .map((o) => o.toString(16).padStart(2, '0'))
    .join('')
  await sql`insert into jeton (valeur) values (${valeur})`
  return valeur
}

export async function jetonValide(valeur: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(valeur)) return false
  const lignes = await sql`select 1 from jeton where valeur = ${valeur}`
  return lignes.length > 0
}

export async function revoquerJetons(): Promise<void> {
  await sql`delete from jeton`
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

export async function depuis(horodatage: string | null): Promise<Enveloppe[]> {
  const lignes = horodatage
    ? await sql`
        select id, type, modifie_le, supprime_le, ciphertext, iv
        from enregistrement where modifie_le > ${horodatage} order by modifie_le
      `
    : await sql`
        select id, type, modifie_le, supprime_le, ciphertext, iv
        from enregistrement order by modifie_le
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
export async function enregistrer(enveloppes: readonly Enveloppe[]): Promise<void> {
  if (enveloppes.length === 0) return
  await sql.begin(async (tx) => {
    for (const e of enveloppes) {
      await tx`
        insert into enregistrement (id, type, modifie_le, supprime_le, ciphertext, iv)
        values (${e.id}, ${e.type}, ${e.modifieLe}, ${e.supprimeLe}, ${e.ciphertext}, ${e.iv})
        on conflict (id) do update set
          type = excluded.type,
          modifie_le = excluded.modifie_le,
          supprime_le = excluded.supprime_le,
          ciphertext = excluded.ciphertext,
          iv = excluded.iv
        where enregistrement.modifie_le < excluded.modifie_le
      `
    }
  })
}

/**
 * Efface le compte et tout ce qu'il porte.
 *
 * Irréversible et voulu tel : c'est la seule façon, pour une utilisatrice qui
 * arrête, de savoir que le miroir n'existe plus. Les trois tables tombent dans
 * la même transaction — un compte effacé qui laisserait ses enregistrements
 * derrière lui les rendrait inaccessibles sans les supprimer, ce qui est le pire
 * des deux mondes.
 *
 * Le serveur redevient vierge : la route de création de compte accepte à nouveau
 * une phrase, comme au premier démarrage.
 */
export async function effacerCompteEtDonnees(): Promise<void> {
  await sql.begin(async (transaction) => {
    await transaction`delete from enregistrement`
    await transaction`delete from jeton`
    await transaction`delete from compte`
  })
}

export async function horodatageServeur(): Promise<string> {
  const lignes = await sql<{ maintenant: Date }[]>`select now() as maintenant`
  return (lignes[0]?.maintenant ?? new Date()).toISOString()
}
