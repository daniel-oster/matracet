import type { Recipe } from '../types'

/** All recipes of a party menu as one printable document. Invisible on screen; in print it
 *  replaces the app (see "Utskrift av en hel festmeny" in paper.css). */
export default function FestPrint({ title, recipes, forbered }: { title: string; recipes: Recipe[]; forbered?: string[] }) {
  return (
    <div className="fest-print">
      <h1>{title}</h1>
      {forbered && <ol>{forbered.map(s => <li key={s}>{s}</li>)}</ol>}
      {recipes.map(recipe => (
        <section key={recipe.slug} className="fest-print-recipe">
          <h2>{recipe.namn} · {recipe.tid_min} min</h2>
          <div className="fest-print-cols">
            <ul className="fest-print-ings">
              {recipe.ingredienser.map((ing, i) => (
                <li key={i}>
                  {ing.grupp && ing.grupp !== recipe.ingredienser[i - 1]?.grupp && (
                    <div className="fest-print-group">{ing.grupp}</div>
                  )}
                  {ing.mangd} {ing.enhet} {ing.vara}
                </li>
              ))}
            </ul>
            <div>
              <ol>{recipe.instruktioner.map((step, i) => <li key={i}>{step}</li>)}</ol>
              {recipe.tips && <p className="fest-print-tips">{recipe.tips}</p>}
            </div>
          </div>
        </section>
      ))}
    </div>
  )
}
