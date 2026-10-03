/**
 * Micro-API — le seul composant serveur du projet.
 *
 * Phase 3 : une unique route, `/api/rapport`, qui relaie vers la passerelle
 * OmniRoute. Elle est la seule détentrice de la clé (§2, §6.4) : la clé n'existe
 * ni dans le bundle client, ni dans une étape de build, ni dans un fichier versionné.
 *
 * Elle ne journalise aucun corps de requête et ne persiste rien (§2.1). Les
 * routes d'authentification et de synchronisation arriveront en phase 4.
 *
 *   docker compose --profile backend up
 */

import { Hono } from 'npm:hono@^4.13.1'
import {
  compteDuJeton,
  compteExiste,
  creerCompte,
  creerJeton,
  depuis,
  effacerCompteEtDonnees,
  enregistrer,
  horodatageServeur,
  preparerSchema,
  revoquerJetons,
  verifierCompte,
  type Enveloppe,
} from './donnees.ts'
// Consigne et message vivent à part : le client les importe aussi, pour montrer
// le prompt exact avant l'envoi (§6.3). Compose monte `partage/` à côté de
// `/app` — voir l'en-tête de `consigne.ts`.
import {
  CATEGORIES,
  composerMessage,
  CONSIGNE,
  type Categorie,
  type DemandeRapport,
  type GroupeMasque,
  type NoteMasquee,
} from '../partage/consigne.ts'

/**
 * Passerelle OmniRoute, compatible OpenAI (`POST /v1/chat/completions`).
 *
 * L'URL n'est pas un secret et vaut comme valeur par défaut ; la clé, elle,
 * n'existe que dans l'environnement de ce service. Le modèle est configurable
 * sans toucher au code : `GET /v1/models` liste ce que la passerelle expose à
 * la clé.
 */
const OMNIROUTE_URL = (Deno.env.get('OMNIROUTE_URL') || 'https://ia.sa-info.fr').replace(/\/+$/, '')
const MODELE = Deno.env.get('OMNIROUTE_MODELE') || 'ollama/qwen3.8:latest'

/**
 * Budget de réflexion.
 *
 * Il part dans le corps de la requête, jamais en suffixe du nom du modèle. Les
 * modèles `claude/*` acceptaient `-low` … `-xhigh` accolé à leur nom ; les
 * `chatgpt-web/*` non — la passerelle compare le nom suffixé à la liste
 * autorisée pour la clé, n'y trouve rien, et répond 403 « Model … is not allowed
 * for this API key ». Constaté, pas supposé.
 *
 * Tous les modèles n'en acceptent pas, et `GET /v1/models` ne permet pas d'en
 * décider : `qwen3.8` n'annonce aucun `effort_tiers` et raisonne très bien,
 * `mistral:7b` n'en annonce pas non plus et refuse en 400. La seule information
 * fiable est la réponse de la passerelle — d'où le repli plus bas.
 *
 * `medium` et non `high` : sur un rapport de trimestre, `high` fait réfléchir
 * `qwen3.8` au-delà de deux minutes et la passerelle est coupée en amont par un
 * 524 Cloudflare — le rapport n'arrive jamais. Mesuré : 46 s en `medium`, plus
 * de 120 s en `high`. La limite n'est pas la nôtre et ne se relève pas d'ici.
 *
 * Vide, l'effort n'est pas envoyé du tout.
 */
const EFFORT = Deno.env.get('OMNIROUTE_EFFORT') ?? 'medium'

/**
 * Notre propre délai d'abandon. Un rapport de trimestre demande une cinquantaine
 * de secondes sur le modèle par défaut ; la marge couvre une passerelle lente.
 *
 * Volontairement plus long que celui de l'infrastructure devant la passerelle,
 * qui coupe autour de deux minutes en 524 : mieux vaut recevoir son statut et
 * pouvoir l'expliquer que d'abandonner en premier sans savoir pourquoi.
 */
const DELAI_GENERATION_MS = 180_000

/**
 * Plafond de sortie.
 *
 * Large à dessein. Un rapport de trimestre tient en quelques milliers de jetons,
 * mais sur un modèle à raisonnement le budget couvre aussi la réflexion, qui se
 * déduit du même compteur. Trop bas, le brouillon s'arrêterait au milieu d'une
 * rubrique sans que le modèle ait mal travaillé. Ce n'est qu'un plafond, pas
 * une dépense.
 */
const JETONS_MAX = 32_000

function estCategorie(valeur: unknown): valeur is Categorie {
  return typeof valeur === 'string' && (CATEGORIES as readonly string[]).includes(valeur)
}

function valider(charge: unknown): DemandeRapport | null {
  if (typeof charge !== 'object' || charge === null) return null
  const c = charge as Record<string, unknown>

  if (typeof c.debut !== 'string' || typeof c.fin !== 'string') return null
  if (typeof c.typeAccueil !== 'string' || typeof c.age !== 'number') return null
  if (!Array.isArray(c.groupes) || c.groupes.length === 0) return null

  const groupes: GroupeMasque[] = []
  for (const brut of c.groupes) {
    if (typeof brut !== 'object' || brut === null) return null
    const g = brut as Record<string, unknown>
    if (!estCategorie(g.categorie) || !Array.isArray(g.notes)) return null

    const notes: NoteMasquee[] = []
    for (const n of g.notes) {
      if (typeof n !== 'object' || n === null) return null
      const note = n as Record<string, unknown>
      if (typeof note.date !== 'string' || typeof note.contenu !== 'string') return null
      notes.push({ date: note.date, contenu: note.contenu })
    }
    if (notes.length > 0) groupes.push({ categorie: g.categorie, notes })
  }

  return groupes.length === 0
    ? null
    : { debut: c.debut, fin: c.fin, typeAccueil: c.typeAccueil, age: c.age, groupes }
}

/**
 * Extrait le texte d'une réponse OpenAI.
 *
 * La passerelle ignore `stream: false` sur une partie de ses alias et répond
 * alors en `text/event-stream` — constaté, pas supposé. Plutôt que d'interdire
 * ces modèles, on recolle les fragments : la route reste utilisable quel que
 * soit le modèle configuré, et le client continue de recevoir un seul JSON.
 */
function extraireContenu(brut: string): { contenu: string; tronque: boolean } | { refus: true } {
  const texte = brut.trim()

  if (texte.startsWith('data:')) {
    let contenu = ''
    let tronque = false
    for (const ligne of texte.split('\n')) {
      if (!ligne.startsWith('data:')) continue
      const charge = ligne.slice(5).trim()
      if (charge === '' || charge === '[DONE]') continue
      try {
        const bloc = JSON.parse(charge)
        const choix = bloc?.choices?.[0]
        const morceau = choix?.delta?.content ?? choix?.message?.content
        if (typeof morceau === 'string') contenu += morceau
        if (choix?.finish_reason === 'length') tronque = true
      } catch {
        // Fragment incomplet ou commentaire de flux : sans conséquence.
      }
    }
    return { contenu: contenu.trim(), tronque }
  }

  const reponse = JSON.parse(texte)
  const choix = reponse?.choices?.[0]
  if (typeof choix?.message?.refusal === 'string' && choix.message.refusal !== '') {
    return { refus: true }
  }
  const contenu = typeof choix?.message?.content === 'string' ? choix.message.content.trim() : ''
  return { contenu, tronque: choix?.finish_reason === 'length' }
}

/**
 * Un appel à la passerelle. Isolé pour pouvoir être rejoué sans effort quand le
 * modèle configuré n'en veut pas — voir `EFFORT`.
 */
function demander(cle: string, demande: DemandeRapport, effort: string): Promise<Response> {
  return fetch(`${OMNIROUTE_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${cle}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: MODELE,
      stream: false,
      max_tokens: JETONS_MAX,
      ...(effort === '' ? {} : { reasoning_effort: effort }),
      messages: [
        { role: 'system', content: CONSIGNE },
        { role: 'user', content: composerMessage(demande) },
      ],
    }),
    signal: AbortSignal.timeout(DELAI_GENERATION_MS),
  })
}

const app = new Hono()

app.get('/api/sante', (c) => c.json({ etat: 'ok' }))

// ── Compte et session (§6.1) ────────────────────────────────────────────────
// Le serveur ne voit jamais la phrase secrète, seulement un secret dérivé dont
// on ne peut pas remonter à elle. Il le rehache avant de le stocker.

const HEXA_256 = /^[0-9a-f]{64}$/

/** Lit `{ identifiant, motDePasseAuth }`, ou rend `null` si la forme cloche. */
async function lireIdentite(
  c: { req: { json: () => Promise<unknown> } },
): Promise<{ identifiant: string; secret: string } | null> {
  const corps = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const identifiant = corps?.identifiant
  const secret = corps?.motDePasseAuth
  if (typeof identifiant !== 'string' || !HEXA_256.test(identifiant)) return null
  if (typeof secret !== 'string' || !HEXA_256.test(secret)) return null
  return { identifiant, secret }
}

app.post('/api/compte', async (c) => {
  if (Deno.env.get('INSCRIPTION_OUVERTE') === '0') {
    return c.json({ erreur: 'La création de compte est fermée sur ce serveur.' }, 403)
  }

  const identite = await lireIdentite(c)
  if (!identite) return c.json({ erreur: 'Secret invalide.' }, 400)

  // Une phrase, un compte : plusieurs cohabitent sur le serveur sans se voir.
  // Retomber sur un identifiant déjà pris supposerait d'avoir retiré deux fois
  // la même phrase sur 63 bits — c'est en pratique la même personne qui rejoue.
  if (await compteExiste(identite.identifiant)) {
    return c.json({ erreur: 'Cette phrase secrète est déjà utilisée.' }, 409)
  }

  await creerCompte(identite.identifiant, identite.secret)
  return c.json({ jeton: await creerJeton(identite.identifiant) })
})

app.post('/api/session', async (c) => {
  const identite = await lireIdentite(c)
  if (!identite || !(await verifierCompte(identite.identifiant, identite.secret))) {
    // Message unique : ne pas révéler si c'est le compte ou le secret qui cloche.
    return c.json({ erreur: 'Phrase secrète incorrecte.' }, 401)
  }
  return c.json({ jeton: await creerJeton(identite.identifiant) })
})

app.delete('/api/session', async (c) => {
  const compte = await compteDeLaRequete(c.req.header('authorization'))
  if (!compte) return c.json({ erreur: 'Non autorisé.' }, 401)
  await revoquerJetons(compte)
  return c.json({ etat: 'ok' })
})

/**
 * Efface le miroir : compte, jetons et enregistrements chiffrés.
 *
 * Sous `/api/compte` et non `/api/sync` : ce n'est pas une synchronisation qui
 * viderait, c'est le compte lui-même qui disparaît. Demande d'être authentifié,
 * donc de connaître la phrase — sans quoi n'importe qui pourrait effacer un
 * miroir qu'il ne peut même pas lire.
 */
app.delete('/api/compte', async (c) => {
  const compte = await compteDeLaRequete(c.req.header('authorization'))
  if (!compte) return c.json({ erreur: 'Non autorisé.' }, 401)
  await effacerCompteEtDonnees(compte)
  return c.json({ etat: 'ok' })
})

/**
 * Le compte que désigne le jeton d'une requête, ou `null`.
 *
 * C'est ici, et nulle part ailleurs, que se décide **à quelles données** une
 * requête a droit : aucune route ne reçoit d'identifiant de compte du client.
 * Un jeton volé ne donne accès qu'au compte pour lequel il a été émis.
 */
async function compteDeLaRequete(entete: string | undefined): Promise<string | null> {
  const jeton = entete?.startsWith('Bearer ') ? entete.slice(7) : ''
  return jeton === '' ? null : await compteDuJeton(jeton)
}

// ── Synchronisation (§6.1) ──────────────────────────────────────────────────
// Le serveur n'est qu'un miroir chiffré. Il ne sait ni ce qu'il stocke, ni de
// quel enfant il s'agit : il compare des dates et recopie des octets.

app.get('/api/sync', async (c) => {
  const compte = await compteDeLaRequete(c.req.header('authorization'))
  if (!compte) return c.json({ erreur: 'Non autorisé.' }, 401)

  const depuisQuand = c.req.query('depuis') ?? null
  return c.json({
    enregistrements: await depuis(compte, depuisQuand),
    horodatage: await horodatageServeur(),
  })
})

app.post('/api/sync', async (c) => {
  const compte = await compteDeLaRequete(c.req.header('authorization'))
  if (!compte) return c.json({ erreur: 'Non autorisé.' }, 401)

  const corps = await c.req.json().catch(() => null)
  const brutes = (corps as { enregistrements?: unknown } | null)?.enregistrements
  if (!Array.isArray(brutes)) return c.json({ erreur: 'Requête illisible.' }, 400)

  const enveloppes: Enveloppe[] = []
  for (const brute of brutes) {
    const e = brute as Record<string, unknown>
    if (
      typeof e.id !== 'string' ||
      typeof e.type !== 'string' ||
      typeof e.modifieLe !== 'string' ||
      typeof e.ciphertext !== 'string' ||
      typeof e.iv !== 'string'
    ) {
      return c.json({ erreur: 'Enregistrement invalide.' }, 400)
    }
    enveloppes.push({
      id: e.id,
      type: e.type,
      modifieLe: e.modifieLe,
      supprimeLe: typeof e.supprimeLe === 'string' ? e.supprimeLe : null,
      ciphertext: e.ciphertext,
      iv: e.iv,
    })
  }

  await enregistrer(compte, enveloppes)
  return c.json({ horodatage: await horodatageServeur() })
})

/** Au-delà, on refuse : cinq minutes de parole tiennent largement en dessous. */
const TAILLE_AUDIO_MAX = 25 * 1024 * 1024

/**
 * Transcription — voie 2 du §6.2, révisée.
 *
 * Firefox n'a jamais livré la Web Speech API, et la plupart des Android n'ont pas
 * de modèle local : sans cette route, la dictée ne fonctionnerait que sur une
 * minorité d'appareils. L'audio est relayé vers le service Whisper de la même
 * infrastructure — jamais vers un tiers — puis **abandonné**. Rien n'est écrit
 * sur disque, ici comme ailleurs : le §6.2 interdit de conserver un fichier
 * audio, pas de le transcrire au passage.
 */
app.post('/api/transcription', async (c) => {
  const amont = Deno.env.get('URL_WHISPER') ?? 'http://whisper:9000'

  let formulaire: FormData
  try {
    formulaire = await c.req.formData()
  } catch {
    return c.json({ erreur: 'Enregistrement illisible.' }, 400)
  }

  const audio = formulaire.get('audio')
  if (!(audio instanceof File) || audio.size === 0) {
    return c.json({ erreur: 'Aucun enregistrement reçu.' }, 400)
  }
  if (audio.size > TAILLE_AUDIO_MAX) {
    return c.json({ erreur: 'Enregistrement trop long. Coupez-le en plusieurs notes.' }, 413)
  }

  const versWhisper = new FormData()
  versWhisper.append('audio_file', audio, 'note')

  try {
    // `vad_filter` écarte les segments sans parole. Sans lui, Whisper hallucine
    // sur du silence ou du bruit de fond et rend des phrases entières issues de
    // ses données d'entraînement — une note inventée, exactement ce qu'un écrit
    // professionnel sur un enfant placé ne doit jamais contenir.
    const reponse = await fetch(
      `${amont}/asr?task=transcribe&language=fr&output=json&encode=true&vad_filter=true`,
      { method: 'POST', body: versWhisper },
    )

    if (!reponse.ok) {
      console.error('Whisper a refusé :', reponse.status)
      return c.json({ erreur: 'La transcription a échoué. Écrivez la note au clavier.' }, 502)
    }

    const resultat = (await reponse.json()) as { text?: unknown }
    if (typeof resultat.text !== 'string') {
      return c.json({ erreur: 'La transcription est revenue vide. Réessayez.' }, 502)
    }

    return c.json({ texte: resultat.text.trim() })
  } catch (erreur) {
    // Ni l'audio ni le texte ne sont journalisés (§2.1).
    console.error('Transcription indisponible :', erreur?.constructor?.name ?? 'inconnu')
    return c.json(
      { erreur: "Le service de transcription est injoignable. Écrivez la note au clavier." },
      503,
    )
  }
})

app.post('/api/rapport', async (c) => {
  const cle = Deno.env.get('OMNIROUTE_API_KEY')
  if (!cle) {
    return c.json(
      { erreur: "La clé d'API n'est pas configurée sur le serveur. Renseignez OMNIROUTE_API_KEY." },
      503,
    )
  }

  let charge: unknown
  try {
    charge = await c.req.json()
  } catch {
    return c.json({ erreur: 'Requête illisible.' }, 400)
  }

  const demande = valider(charge)
  if (!demande) {
    return c.json({ erreur: 'Requête incomplète : aucune note exploitable.' }, 400)
  }

  try {
    let reponse = await demander(cle, demande, EFFORT)

    // Un effort mal apparié au modèle fait échouer la génération entière, sur un
    // 400 que rien ne laissait prévoir. Plutôt que de rendre cette erreur à une
    // assistante familiale qui n'a pas à connaître la notion, on rejoue sans
    // effort : le rapport sort, simplement sans réflexion étendue.
    if (reponse.status === 400 && EFFORT !== '') {
      console.error("Effort refusé par le modèle : nouvelle tentative sans réflexion étendue")
      reponse = await demander(cle, demande, '')
    }

    const brut = await reponse.text()

    if (!reponse.ok) {
      // Le corps d'erreur de la passerelle peut citer la requête : on ne
      // journalise que le statut (§2.1).
      console.error('Échec de génération : passerelle', reponse.status)

      // 504 et 524 : c'est l'infrastructure devant la passerelle qui a coupé,
      // pas nous — notre propre délai est plus long. Le motif est le même que
      // celui d'un TimeoutError, et la conduite à tenir aussi.
      const tropLong = reponse.status === 504 || reponse.status === 524

      return c.json(
        {
          erreur:
            reponse.status === 401 || reponse.status === 403
              ? "La clé d'API est refusée par la passerelle."
              : tropLong
                ? "La génération a dépassé le délai d'attente. Réessayez sur une période plus courte."
                : "La génération a échoué. Vos notes sont intactes sur l'appareil.",
        },
        502,
      )
    }

    const resultat = extraireContenu(brut)

    if ('refus' in resultat) {
      return c.json({ erreur: 'La génération a été refusée. Réessayez ou rédigez à la main.' }, 502)
    }

    if (resultat.contenu === '') {
      return c.json({ erreur: 'La génération est revenue vide. Réessayez.' }, 502)
    }

    // Tronqué, le brouillon s'arrête au milieu d'une rubrique. Mieux vaut le
    // rendre avec l'avertissement que le laisser passer pour complet.
    return c.json(
      resultat.tronque
        ? { contenu: resultat.contenu, avertissement: 'Le brouillon a été tronqué : réduisez la période ou le nombre de notes.' }
        : { contenu: resultat.contenu },
    )
  } catch (erreur) {
    // On ne journalise ni la requête ni la réponse (§2.1). Le nom de la classe
    // d'erreur suffit à diagnostiquer — « TimeoutError » ou « TypeError » se lit
    // sans qu'aucune note ait été conservée.
    const nom = (erreur as { name?: unknown })?.name
    console.error('Échec de génération :', typeof nom === 'string' ? nom : 'inconnu')

    return c.json(
      {
        erreur:
          nom === 'TimeoutError'
            ? "La génération a dépassé le délai d'attente. Réessayez sur une période plus courte."
            : "La génération a échoué. Vos notes sont intactes sur l'appareil.",
      },
      502,
    )
  }
})

await preparerSchema()

Deno.serve({ port: 8787, hostname: '0.0.0.0' }, app.fetch)
