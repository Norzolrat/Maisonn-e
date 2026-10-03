import { bd, type Suivi } from './schema'
import type { Enfant, Note } from './types'

/**
 * Toute écriture sur un enfant ou une note passe par ici.
 *
 * L'objet et sa trace de modification sont écrits **dans la même transaction** :
 * il devient impossible d'enregistrer une note sans que la synchronisation le
 * sache, ou de la supprimer sans laisser de pierre tombale (§6.1).
 *
 * Les hooks Dexie auraient été plus difficiles à rendre fiables : ils s'exécutent
 * dans la transaction en cours, qui ne porte pas la table `suivi`, et échoueraient
 * donc sur la plupart de nos écritures.
 */

function trace(table: Suivi['table'], id: string, supprime = false): Suivi {
  const maintenant = new Date().toISOString()
  return {
    cle: `${table}:${id}`,
    table,
    id,
    modifieLe: maintenant,
    supprimeLe: supprime ? maintenant : null,
    aEnvoyer: 1,
  }
}

export async function enregistrerEnfant(enfant: Enfant): Promise<void> {
  await bd.transaction('rw', bd.enfants, bd.suivi, async () => {
    await bd.enfants.put(enfant)
    await bd.suivi.put(trace('enfants', enfant.id))
  })
}

export async function enregistrerNote(note: Note): Promise<void> {
  await bd.transaction('rw', bd.notes, bd.suivi, async () => {
    await bd.notes.put(note)
    await bd.suivi.put(trace('notes', note.id))
  })
}

export async function modifierNote(id: string, champs: Partial<Note>): Promise<void> {
  await bd.transaction('rw', bd.notes, bd.suivi, async () => {
    await bd.notes.update(id, champs)
    await bd.suivi.put(trace('notes', id))
  })
}

export async function supprimerNote(id: string): Promise<void> {
  await bd.transaction('rw', bd.notes, bd.suivi, async () => {
    await bd.notes.delete(id)
    await bd.suivi.put(trace('notes', id, true))
  })
}

/** Supprime un enfant **et toutes ses notes** (§5.5), avec leurs pierres tombales. */
export async function supprimerEnfant(id: string): Promise<void> {
  await bd.transaction('rw', bd.enfants, bd.notes, bd.rapports, bd.suivi, async () => {
    const notes = await bd.notes.where('enfantId').equals(id).toArray()
    for (const note of notes) {
      await bd.notes.delete(note.id)
      await bd.suivi.put(trace('notes', note.id, true))
    }
    await bd.rapports.where('enfantId').equals(id).delete()
    await bd.enfants.delete(id)
    await bd.suivi.put(trace('enfants', id, true))
  })
}

/** Ce qui reste à pousser. */
export function enAttenteDEnvoi(): Promise<Suivi[]> {
  return bd.suivi.where('aEnvoyer').equals(1).toArray()
}

export function nombreEnAttente(): Promise<number> {
  return bd.suivi.where('aEnvoyer').equals(1).count()
}

/**
 * Applique une modification **venue du serveur**. Contrairement aux fonctions
 * ci-dessus, elle ne marque rien à renvoyer : sans quoi chaque réception
 * déclencherait un envoi, et les deux appareils se renverraient indéfiniment la
 * même donnée.
 */
export async function appliquerDistant(
  table: Suivi['table'],
  id: string,
  modifieLe: string,
  valeur: Enfant | Note | null,
): Promise<void> {
  const cible = table === 'enfants' ? bd.enfants : bd.notes
  await bd.transaction('rw', cible, bd.suivi, async () => {
    if (valeur === null) await cible.delete(id)
    else await (cible as typeof bd.enfants).put(valeur as Enfant)

    await bd.suivi.put({
      cle: `${table}:${id}`,
      table,
      id,
      modifieLe,
      supprimeLe: valeur === null ? modifieLe : null,
      aEnvoyer: 0,
    })
  })
}

/**
 * Remet tout le contenu local en file d'envoi.
 *
 * À appeler en rejoignant ou en créant un compte, jamais en déverrouillant :
 * après une première synchronisation, toutes les traces sont à `aEnvoyer = 0`,
 * et rien ne les remet à 1. Un appareil qui changeait de compte gardait donc ses
 * notes pour lui — `enAttenteDEnvoi()` ne rendait rien et le nouveau compte
 * restait vide, sans que rien ne le signale.
 *
 * Les `modifieLe` existants sont **conservés**. Les remplacer par l'heure
 * courante ferait gagner du local contre du serveur plus récent au moment de
 * trancher, ce qui écraserait des notes à jour par des anciennes.
 */
export async function remettreToutAEnvoyer(): Promise<void> {
  await bd.transaction('rw', bd.enfants, bd.notes, bd.suivi, async () => {
    for (const trace of await bd.suivi.toArray()) {
      if (trace.aEnvoyer !== 1) await bd.suivi.put({ ...trace, aEnvoyer: 1 })
    }

    // Filet : une ligne sans trace ne serait jamais poussée. Toute écriture passe
    // par ce module et en crée une, donc le cas ne devrait pas exister — mais s'il
    // existe, l'oublier ici perdrait la note en silence.
    const maintenant = new Date().toISOString()
    for (const table of ['enfants', 'notes'] as const) {
      const cible = table === 'enfants' ? bd.enfants : bd.notes
      for (const ligne of await cible.toArray()) {
        const cle = `${table}:${ligne.id}`
        if (await bd.suivi.get(cle)) continue
        await bd.suivi.put({
          cle,
          table,
          id: ligne.id,
          modifieLe: maintenant,
          supprimeLe: null,
          aEnvoyer: 1,
        })
      }
    }
  })
}

/** Marque comme envoyé, sans toucher à la date de modification. */
export async function marquerEnvoye(cles: readonly string[]): Promise<void> {
  if (cles.length === 0) return
  await bd.transaction('rw', bd.suivi, async () => {
    for (const cle of cles) {
      const trace = await bd.suivi.get(cle)
      if (trace) await bd.suivi.put({ ...trace, aEnvoyer: 0 })
    }
  })
}
