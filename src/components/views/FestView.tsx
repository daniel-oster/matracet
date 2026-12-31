import { useEffect, useState } from 'react'
import type { Recipe, RecipeIndexEntry } from '../../types'
import { fetchData } from '../../lib/dataFetch'
import IngredientPickerModal from '../IngredientPickerModal'
import TopBar from '../TopBar'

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
  const [shopping, setShopping] = useState<{ title: string; recipes: Recipe[] } | null>(null)

  useEffect(() => {
    fetchData('/matracet/data/fester.json')
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then((d: { fester: Fest[] }) => setFester(d.fester))
      .catch(() => setFailed(true))
  }, [])

  async function shopFor(fest: Fest) {
    try {
      const recipes = await Promise.all(fest.ratter.flatMap(r => r.recept).map(async slug => {
        const res = await fetchData(`/matracet/data/recipes/${slug}/recept.json`)
        if (!res.ok) throw new Error(slug)
        return res.json() as Promise<Recipe>
      }))
      setShopping({ title: fest.namn, recipes })
    } catch {
      setFailed(true)
    }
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
              <button type="button" className="overlay-add-shop-btn" onClick={() => shopFor(fest)}>
                🛒 Lägg hela menyn i inköpslistan
              </button>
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
      {shopping && (
        <IngredientPickerModal recipes={shopping.recipes} title={shopping.title} onClose={() => setShopping(null)} />
      )}
    </div>
  )
}
