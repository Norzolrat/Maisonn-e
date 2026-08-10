import { useEffect, useState } from 'react'

/**
 * §2 : l'application fonctionne sans réseau. Encore faut-il le dire, sinon
 * l'absence de synchronisation ressemble à une panne.
 *
 * Le ton du §7 : ce qui s'est passé, et ce que ça change. Ici, rien — les notes
 * s'écrivent exactement pareil.
 */
export function BandeauHorsLigne() {
  const [horsLigne, setHorsLigne] = useState(() =>
    typeof navigator === 'undefined' ? false : navigator.onLine === false,
  )

  useEffect(() => {
    const enLigne = () => setHorsLigne(false)
    const perdu = () => setHorsLigne(true)
    window.addEventListener('online', enLigne)
    window.addEventListener('offline', perdu)
    return () => {
      window.removeEventListener('online', enLigne)
      window.removeEventListener('offline', perdu)
    }
  }, [])

  if (!horsLigne) return null

  return (
    <p
      role="status"
      className="sans-impression m-0 bg-alerte/15 px-5 py-2 text-center text-sm text-alerte"
    >
      Hors ligne. Vos notes s’enregistrent sur cet appareil et partiront au retour du réseau.
    </p>
  )
}
