import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Recipe, RecipeIndexEntry } from '../../types'
import { fetchData } from '../../lib/dataFetch'
import IngredientPickerModal from '../IngredientPickerModal'
import TopBar from '../TopBar'
import FestPrint from '../FestPrint'

/** A party menu (public/data/fester.json): a whole set of recipes served together. */
interface Fest {
  slug: string
  namn: string
  emoji: string
  beskrivning: string
  ratter: { rubrik: string; recept: string[] }[]
  forbered?: string[]
}

interface Props {
  onBack: () => void
  recipeIndex: RecipeIndexEntry[]
  onOpenRecipe: (slug: string) => void
}

export default function FestView({ onBack, recipeIndex, onOpenRecipe }: Props) {
  const [fester, setFester] = useState<Fest[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState<Record<string, Recipe[]>>({})
  const [shopping, setShopping] = useState<{ title: string; recipes: Recipe[] } | null>(null)

  useEffect(() => {
    fetchData('/matracet/data/fester.json')
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then((d: { fester: Fest[] }) => setFester(d.fester))
      .catch(() => setFailed(true))
  }, [])

  // Loaded up front so that printing happens directly on the tap (iOS ignores a late print call).
  useEffect(() => {
    fester?.forEach(async fest => {
      try {
        const recipes = await Promise.all(fest.ratter.flatMap(r => r.recept).map(async slug => {
          const res = await fetchData(`/matracet/data/recipes/${slug}/recept.json`)
          if (!res.ok) throw new Error(slug)
          return res.json() as Promise<Recipe>
        }))
        setLoaded(prev => ({ ...prev, [fest.slug]: recipes }))
      } catch {
        setFailed(true)
      }
    })
  }, [fester])

  const [printing, setPrinting] = useState<string | null>(null)

  useEffect(() => {
    if (printing) window.print()
    // Kept mounted afterwards: some browsers build the preview after print() returns.
  }, [printing])

  function print(slug: string) {
    if (printing === slug) window.print()
    else setPrinting(slug)
  }

  return (
    <div className="screen screen--fest">
      <TopBar onBack={onBack} eyebrow="Hela menyer" title="Festmiddag" />
      <div className="screen-body">
        <div className="recipe-scroll-list">
          {failed && <div className="recipe-search-empty">Kunde inte hämta allt. Försök igen.</div>}
          {fester?.map(fest => (
            <section key={fest.slug}>
              <h2 className="fest-title">{fest.emoji} {fest.namn}</h2>
              <p className="fest-sub">{fest.beskrivning}</p>
              <div className="fest-actions">
                <button
                  type="button"
                  className="overlay-add-shop-btn"
                  disabled={!loaded[fest.slug]}
                  onClick={() => setShopping({ title: fest.namn, recipes: loaded[fest.slug] })}
                >
                  🛒 Lägg hela menyn i inköpslistan
                </button>
                <button
                  type="button"
                  className="overlay-add-shop-btn"
                  disabled={!loaded[fest.slug]}
                  onClick={() => print(fest.slug)}
                >
                  🖨 Skriv ut alla recept
                </button>
              </div>
              {fest.ratter.map(group => (
                <div key={group.rubrik}>
                  <h3 className="fest-rubrik">{group.rubrik}</h3>
                  {group.recept.map(slug => {
                    const r = recipeIndex.find(x => x.slug === slug)
                    if (!r) return null
                    return (
                      <div key={slug} className="recipe-card-wrap">
                        <button className="recipe-card-btn" onClick={() => onOpenRecipe(slug)}>
                          <div className="recipe-card-info">
                            <div className="recipe-card-name">{r.namn}</div>
                            <div className="recipe-card-meta">{r.tid_min} min</div>
                          </div>
                        </button>
                      </div>
                    )
                  })}
                </div>
              ))}
              {fest.forbered && (
                <div>
                  <h3 className="fest-rubrik">Så hinner ni</h3>
                  <ol className="fest-steps">{fest.forbered.map(s => <li key={s}>{s}</li>)}</ol>
                </div>
              )}
            </section>
          ))}
        </div>
      </div>
      {fester?.filter(f => f.slug === printing).map(f => createPortal(
        <FestPrint title={f.namn} recipes={loaded[f.slug]} forbered={f.forbered} />,
        document.body,
      ))}
      {shopping && (
        <IngredientPickerModal recipes={shopping.recipes} title={shopping.title} onClose={() => setShopping(null)} />
      )}
    </div>
  )
}
