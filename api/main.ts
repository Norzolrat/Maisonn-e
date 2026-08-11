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
  compteExiste,
  creerCompte,
  creerJeton,
  depuis,
  enregistrer,
  horodatageServeur,
  jetonValide,
  preparerSchema,
  revoquerJetons,
  verifierCompte,
  type Enveloppe,
} from './donnees.ts'

/**
 * Passerelle OmniRoute, compatible OpenAI (`POST /v1/chat/completions`).
 *
 * L'URL n'est pas un secret et vaut comme valeur par défaut ; la clé, elle,
 * n'existe que dans l'environnement de ce service. Le modèle est configurable
 * sans toucher au code : la passerelle expose aussi bien des alias `auto/*`
 * que des modèles nommés, et le suffixe d'effort (`-low` … `-xhigh`) remplace
 * l'`output_config.effort` que portait l'appel direct.
 */
const OMNIROUTE_URL = (Deno.env.get('OMNIROUTE_URL') || 'https://ia.sa-info.fr').replace(/\/+$/, '')
const MODELE = Deno.env.get('OMNIROUTE_MODELE') || 'claude/claude-sonnet-5-high'

/** Un rapport de trimestre demande une quinzaine de secondes ; la marge couvre
 *  une passerelle lente ou un modèle qui réfléchit longuement. */
const DELAI_GENERATION_MS = 180_000

const CATEGORIES = ['observation', 'sante', 'scolarite', 'famille', 'incident', 'activite'] as const

type Categorie = (typeof CATEGORIES)[number]

type NoteMasquee = { date: string; contenu: string }
type GroupeMasque = { categorie: Categorie; notes: NoteMasquee[] }

type DemandeRapport = {
  debut: string
  fin: string
  typeAccueil: string
  age: number
  groupes: GroupeMasque[]
}

/**
 * §6.4 — la structure est imposée, et l'interdiction d'inventer est répétée
 * parce que c'est l'échec le plus grave possible pour ce produit : un fait
 * inventé dans un écrit professionnel sur un enfant placé.
 */
const CONSIGNE = `Tu rédiges le brouillon d'un rapport de situation pour une assistante familiale, à partir de ses notes d'observation.

Structure, dans cet ordre, en titres de niveau 2 :
## Santé
## Scolarité
## Développement et comportement
## Socialisation
## Relations familiales
## Autonomie
## Synthèse et perspectives

Règles impératives :
- N'écris QUE ce qui figure dans les notes fournies. N'ajoute aucun fait, aucun chiffre, aucun nom, aucune date qui n'y soit pas. Inventer un fait est l'échec le plus grave possible.
- Omets entièrement une rubrique si aucune note ne l'alimente. Ne la remplis jamais de généralités ni de formules d'attente.
- Registre professionnel et factuel. Décris ce qui a été observé, pas ce que tu en déduis. Quand une note rapporte une hypothèse ou une impression, présente-la explicitement comme telle ("l'assistante familiale observe que...", "il semble que...").
- Rattache les faits marquants à leur date.
- Les identités sont remplacées par des jetons entre crochets : [ENFANT], [REFERENT], [SERVICE], [ETABLISSEMENT], [MEDECIN], [AUTRE_1]... Réutilise-les tels quels, à l'identique. N'invente jamais de prénom ni de nom, et ne cherche pas à deviner ce que masque un jeton.
- Le genre de l'enfant ne t'est pas donné. N'écris jamais "il/elle", "revenu(e)" ni aucun doublet de ce genre : si les notes rendent l'accord évident, suis-le ; sinon tourne la phrase pour l'éviter, en reprenant [ENFANT] comme sujet ou en nominalisant.
- Écris en français, en markdown simple : titres de niveau 2, paragraphes, listes à puces. Pas de tableau, pas de titre de niveau 1.
- Ne rédige ni introduction, ni conclusion en dehors de la rubrique "Synthèse et perspectives".`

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

const LIBELLES: Record<Categorie, string> = {
  observation: 'Observations',
  sante: 'Santé',
  scolarite: 'Scolarité',
  famille: 'Famille',
  incident: 'Incidents',
  activite: 'Activités',
}

function composerMessage(demande: DemandeRapport): string {
  const corps = demande.groupes
    .map((groupe) => {
      const lignes = [...groupe.notes]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((note) => `- ${note.date} : ${note.contenu}`)
        .join('\n')
      return `### ${LIBELLES[groupe.categorie]}\n${lignes}`
    })
    .join('\n\n')

  return `Période couverte : du ${demande.debut} au ${demande.fin}.
Type d'accueil : ${demande.typeAccueil}. Âge de l'enfant : ${demande.age} ans.

Notes, groupées par catégorie et triées par date :

${corps}`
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

const app = new Hono()

app.get('/api/sante', (c) => c.json({ etat: 'ok' }))

// ── Compte et session (§6.1) ────────────────────────────────────────────────
// Le serveur ne voit jamais la phrase secrète, seulement un secret dérivé dont
// on ne peut pas remonter à elle. Il le rehache avant de le stocker.

app.get('/api/compte', async (c) => c.json({ existe: await compteExiste() }))

app.post('/api/compte', async (c) => {
  if (Deno.env.get('INSCRIPTION_OUVERTE') === '0') {
    return c.json({ erreur: 'La création de compte est fermée sur ce serveur.' }, 403)
  }
  if (await compteExiste()) {
    return c.json({ erreur: 'Un compte existe déjà sur ce serveur.' }, 409)
  }

  const corps = await c.req.json().catch(() => null)
  const secret = (corps as { motDePasseAuth?: unknown } | null)?.motDePasseAuth
  if (typeof secret !== 'string' || !/^[0-9a-f]{64}$/.test(secret)) {
    return c.json({ erreur: 'Secret invalide.' }, 400)
  }

  await creerCompte(secret)
  return c.json({ jeton: await creerJeton() })
})

app.post('/api/session', async (c) => {
  const corps = await c.req.json().catch(() => null)
  const secret = (corps as { motDePasseAuth?: unknown } | null)?.motDePasseAuth
  if (typeof secret !== 'string' || !(await verifierCompte(secret))) {
    // Message unique : ne pas révéler si c'est le compte ou le secret qui cloche.
    return c.json({ erreur: 'Phrase secrète incorrecte.' }, 401)
  }
  return c.json({ jeton: await creerJeton() })
})

app.delete('/api/session', async (c) => {
  if (!(await autorise(c.req.header('authorization')))) return c.json({ erreur: 'Non autorisé.' }, 401)
  await revoquerJetons()
  return c.json({ etat: 'ok' })
})

async function autorise(entete: string | undefined): Promise<boolean> {
  const jeton = entete?.startsWith('Bearer ') ? entete.slice(7) : ''
  return jeton !== '' && (await jetonValide(jeton))
}

// ── Synchronisation (§6.1) ──────────────────────────────────────────────────
// Le serveur n'est qu'un miroir chiffré. Il ne sait ni ce qu'il stocke, ni de
// quel enfant il s'agit : il compare des dates et recopie des octets.

app.get('/api/sync', async (c) => {
  if (!(await autorise(c.req.header('authorization')))) return c.json({ erreur: 'Non autorisé.' }, 401)

  const depuisQuand = c.req.query('depuis') ?? null
  return c.json({
    enregistrements: await depuis(depuisQuand),
    horodatage: await horodatageServeur(),
  })
})

app.post('/api/sync', async (c) => {
  if (!(await autorise(c.req.header('authorization')))) return c.json({ erreur: 'Non autorisé.' }, 401)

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

  await enregistrer(enveloppes)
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
    const reponse = await fetch(`${OMNIROUTE_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${cle}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: MODELE,
        stream: false,
        max_tokens: 16000,
        messages: [
          { role: 'system', content: CONSIGNE },
          { role: 'user', content: composerMessage(demande) },
        ],
      }),
      signal: AbortSignal.timeout(DELAI_GENERATION_MS),
    })

    const brut = await reponse.text()

    if (!reponse.ok) {
      // Le corps d'erreur de la passerelle peut citer la requête : on ne
      // journalise que le statut (§2.1).
      console.error('Échec de génération : passerelle', reponse.status)
      return c.json(
        {
          erreur:
            reponse.status === 401 || reponse.status === 403
              ? "La clé d'API est refusée par la passerelle."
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
