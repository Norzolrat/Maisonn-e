/**
 * Dérivation PBKDF2 hors du thread principal.
 *
 * Le coût de 300 000 itérations varie fortement selon l'appareil ; plutôt que de
 * parier sur le plus lent, on déporte ici la seule partie coûteuse (§6.1). La
 * suite, immédiate, reste dans `crypto.ts`. La phrase secrète ne sort pas de l'onglet : un worker
 * partage l'origine et la mémoire du processus, il n'y a pas de réseau ici.
 */

type Demande = { phrase: string; sel: Uint8Array; iterations: number }

self.onmessage = async (evenement: MessageEvent<Demande>) => {
  const { phrase, sel, iterations } = evenement.data
  try {
    const materiel = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(phrase.normalize('NFKC')),
      'PBKDF2',
      false,
      ['deriveBits'],
    )
    const maitre = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: sel as BufferSource, iterations, hash: 'SHA-256' },
      materiel,
      256,
    )
    ;(self as unknown as Worker).postMessage({ maitre }, [maitre])
  } catch {
    ;(self as unknown as Worker).postMessage({ erreur: 'dérivation impossible' })
  }
}
