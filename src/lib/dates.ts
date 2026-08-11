/** Fonctions de date. Pures, testables sans monter de composant (voir CLAUDE.md). */

const MS_PAR_JOUR = 86_400_000

/** Date du jour au format ISO court, `AAAA-MM-JJ`, en heure locale. */
export function jourISO(date: Date = new Date()): string {
  const annee = date.getFullYear()
  const mois = String(date.getMonth() + 1).padStart(2, '0')
  const jour = String(date.getDate()).padStart(2, '0')
  return `${annee}-${mois}-${jour}`
}

/** Le jour situé `n` jours avant `depuis`, au format `AAAA-MM-JJ`. */
export function ilYAJours(n: number, depuis: Date = new Date()): string {
  return jourISO(new Date(depuis.getTime() - n * MS_PAR_JOUR))
}

/** Nombre de jours pleins écoulés depuis une date ISO. */
export function joursDepuis(iso: string, aujourdhui: Date = new Date()): number {
  const debut = new Date(`${iso.slice(0, 10)}T00:00:00`)
  const fin = new Date(jourISO(aujourdhui) + 'T00:00:00')
  return Math.round((fin.getTime() - debut.getTime()) / MS_PAR_JOUR)
}

/**
 * Âge en années révolues. On compare mois puis jour plutôt que de diviser par
 * 365,25 : sur un enfant de six ans, l'approximation se trompe d'un an autour de
 * l'anniversaire, et c'est le genre de détail qui décrédibilise un rapport.
 */
export function age(dateNaissance: string, aujourdhui: Date = new Date()): number {
  const naissance = new Date(`${dateNaissance.slice(0, 10)}T00:00:00`)
  let annees = aujourdhui.getFullYear() - naissance.getFullYear()
  const moisEcoule = aujourdhui.getMonth() - naissance.getMonth()
  if (moisEcoule < 0 || (moisEcoule === 0 && aujourdhui.getDate() < naissance.getDate())) {
    annees -= 1
  }
  return annees
}

/** Nombre de jours d'un mois donné, année bissextile comprise. */
export function joursDansLeMois(annee: number, mois: number): number {
  // Le jour 0 du mois suivant est le dernier du mois demandé — la seule forme
  // qui n'ait pas à connaître ni les mois courts ni la règle des bissextiles.
  return new Date(annee, mois, 0).getDate()
}

/**
 * Compose une date ISO en ramenant le jour au dernier du mois s'il déborde.
 *
 * Sans ce ramassage, passer du 31 mars à février donnerait un 31 février que
 * `new Date` reporterait silencieusement au 2 ou 3 mars : la date affichée ne
 * serait plus celle qu'on vient de choisir.
 */
export function composerJour(annee: number, mois: number, jour: number): string {
  const dernier = joursDansLeMois(annee, mois)
  const retenu = Math.min(Math.max(jour, 1), dernier)
  return `${String(annee).padStart(4, '0')}-${String(mois).padStart(2, '0')}-${String(retenu).padStart(2, '0')}`
}

const FORMAT_JOUR = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

/** « mardi 12 août » — l'en-tête de journée dans le journal (§5.2). */
export function formaterJour(iso: string): string {
  return FORMAT_JOUR.format(new Date(`${iso.slice(0, 10)}T12:00:00`))
}

const FORMAT_JOUR_SEMAINE = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' })

/**
 * « mardi » — le seul mot qu'un sélecteur de date n'affiche pas.
 *
 * Rappeler la date entière à côté d'un champ qui la montre déjà prenait de la
 * largeur pour rien, et faisait passer la saisie sur deux lignes.
 */
export function jourDeSemaine(iso: string): string {
  return FORMAT_JOUR_SEMAINE.format(new Date(`${iso.slice(0, 10)}T12:00:00`))
}

/** Formulation relative courte, pour la date de dernière note sur une carte (§5.1). */
export function formulerAnciennete(iso: string, aujourdhui: Date = new Date()): string {
  const jours = joursDepuis(iso, aujourdhui)
  if (jours <= 0) return "aujourd'hui"
  if (jours === 1) return 'hier'
  if (jours < 7) return `il y a ${jours} jours`
  if (jours < 14) return 'la semaine dernière'
  return `il y a ${Math.floor(jours / 7)} semaines`
}

/**
 * Heure de l'observation.
 *
 * Le §4 définit `date` comme « ISO, date de l'observation » : un horodatage
 * complet (`2026-08-10T14:30`) reste conforme, et le modèle n'a pas à changer.
 * Les notes écrites avant l'ajout de l'heure ne portent qu'un jour : tout ce qui
 * suit accepte les deux formes, et le groupement par jour tronque de toute façon
 * aux dix premiers caractères.
 */

/** `2026-08-10T14:30` → `2026-08-10`. */
export function jourDe(iso: string): string {
  return iso.slice(0, 10)
}

/** `2026-08-10T14:30` → `14:30`. Chaîne vide si la note ne porte pas d'heure. */
export function heureDe(iso: string): string {
  return iso.length >= 16 && iso[10] === 'T' ? iso.slice(11, 16) : ''
}

/** Recompose un horodatage. Sans heure, on garde un jour seul plutôt qu'un minuit trompeur. */
export function combinerJourEtHeure(jour: string, heure: string): string {
  const j = jourDe(jour)
  return /^\d{2}:\d{2}$/.test(heure) ? `${j}T${heure}` : j
}

/** L'heure qu'il est, au format d'un champ `time`. */
export function heureCourante(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
