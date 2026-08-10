import { Fragment as FragmentReact } from 'react'
import { analyserMarkdown, type Bloc, type Fragment } from '../lib/markdown'

function Fragments({ fragments }: { fragments: readonly Fragment[] }) {
  return (
    <>
      {fragments.map((fragment, index) => (
        <FragmentReact key={index}>
          {fragment.gras ? <strong>{fragment.texte}</strong> : fragment.texte}
        </FragmentReact>
      ))}
    </>
  )
}

function BlocRendu({ bloc }: { bloc: Bloc }) {
  switch (bloc.type) {
    case 'titre': {
      const classes = {
        1: 'mt-6 mb-2 text-2xl font-bold',
        2: 'mt-6 mb-2 text-xl font-bold',
        3: 'mt-4 mb-1 text-lg font-bold',
      }[bloc.niveau]
      const Balise = `h${bloc.niveau + 1}` as 'h2' | 'h3' | 'h4'
      return (
        <Balise className={classes}>
          <Fragments fragments={bloc.fragments} />
        </Balise>
      )
    }
    case 'paragraphe':
      return (
        <p className="my-3">
          <Fragments fragments={bloc.fragments} />
        </p>
      )
    case 'liste':
      return (
        <ul className="my-3 list-disc pl-6">
          {bloc.elements.map((element, index) => (
            <li key={index} className="my-1">
              <Fragments fragments={element} />
            </li>
          ))}
        </ul>
      )
  }
}

/**
 * Rend le markdown en éléments React — jamais en HTML brut. Le texte vient d'un
 * modèle de langue : le passer par `dangerouslySetInnerHTML` ouvrirait une porte
 * qu'aucune relecture ne refermerait de façon fiable.
 *
 * La police document (Source Serif 4) n'est appliquée qu'ici : le rapport doit
 * ressembler à un document, pas à un écran (§7).
 */
export function Markdown({ source }: { source: string }) {
  const blocs = analyserMarkdown(source)
  return (
    <div style={{ fontFamily: 'var(--font-document)' }}>
      {blocs.map((bloc, index) => (
        <BlocRendu key={index} bloc={bloc} />
      ))}
    </div>
  )
}
