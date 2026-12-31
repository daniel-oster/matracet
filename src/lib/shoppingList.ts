export function formatAmount(mangd: number, enhet: string): string {
  const n = Number.isInteger(mangd) ? mangd : Math.round(mangd * 10) / 10
  return enhet ? `${n} ${enhet}` : `${n}`
}

/** Singular and plural of the units that are bought whole. */
const WHOLE_UNITS = [
  ['st', 'st'], ['burk', 'burkar'], ['kruka', 'krukor'], ['ask', 'askar'], ['flaska', 'flaskor'],
  ['skiva', 'skivor'], ['blad', 'blad'], ['klyfta', 'klyftor'], ['kvist', 'kvistar'], ['port', 'port'],
]
const DL_PER: Record<string, number> = { l: 10, dl: 1, msk: 0.15, tsk: 0.05 }

/** An amount as shown on the shopping list: rounded up to something you can buy or measure
 *  ("1.8 burk" -> "2 burkar", "4.5 dl + 1 msk" -> "5 dl"). The stored amount keeps the exact
 *  value; anything not recognised is shown as it is. */
export function shoppingAmount(amount: string, vara: string): string {
  const parts = amount.split(' + ').map(part => {
    const m = /^(\d+(?:[.,]\d+)?) (\S+)$/.exec(part)
    return m ? { n: Number(m[1].replace(',', '.')), unit: m[2] } : null
  })
  if (parts.some(p => !p)) return amount
  const known = parts as { n: number; unit: string }[]
  const roundUp = (n: number, step: number) => Math.ceil(n / step - 1e-9) * step
  if (known.length > 1 && known.every(p => p.unit in DL_PER)) {
    return `${roundUp(known.reduce((sum, p) => sum + p.n * DL_PER[p.unit], 0), 0.5)} dl`
  }
  return known.map(({ n, unit }) => {
    const forms = WHOLE_UNITS.find(f => f.includes(unit))
    if (forms) {
      const whole = roundUp(n, 1)
      const text = `${whole} ${forms[whole === 1 ? 0 : 1]}`
      return forms[0] === 'skiva' && /bröd/i.test(vara) ? `minst ${text}` : text
    }
    if (unit === 'dl') return `${roundUp(n, 0.5)} dl`
    return `${roundUp(n, 1)} ${unit}`
  }).join(' + ')
}

/** "2026-W29" -> "v.29 · 2026" — same display format FyndView uses for offer weeks. */
export function formatOfferWeek(vecka: string): string {
  const [year, wk] = vecka.split('-W')
  return `v.${wk} · ${year}`
}

/** One shopping-list line: the item, optionally why it's there (a meal name, a matched
 * bargain's store/brand, and/or the week that offer was valid), and optionally its price —
 * same shape on screen and in the copy-to-clipboard text. */
export function formatShopLine(main: string, why?: string | null, price?: string | null, week?: string | null): string {
  let line = main
  const paren = [why, week].filter(Boolean).join(', ')
  if (paren) line += ` (${paren})`
  if (price) line += ` — ${price}`
  return line
}

export interface ShoppingListTextInput {
  weekLabel: string
  /** Already-formatted lines, one per item, in the same (aisle-walk) order shown on screen. */
  lines: string[]
  removedLabels: string[]
}

/** Plain-text snapshot of the current list, meant to be copied and pasted back as a prompt. */
export function buildShoppingListText({ weekLabel, lines, removedLabels }: ShoppingListTextInput): string {
  const out: string[] = [`Inköpslista – ${weekLabel}`, '']

  if (lines.length > 0) {
    for (const l of lines) out.push(`- ${l}`)
    out.push('')
  } else {
    out.push('(Listan är tom.)')
    out.push('')
  }

  if (removedLabels.length > 0) {
    out.push('—')
    out.push('Bortmarkerat (redan hemma / inte längre aktuellt)')
    for (const r of removedLabels) out.push(`- ${r}`)
  }

  return out.join('\n').trim()
}

/** The ingredients of one or more recipes as shopping rows: the same item in the same unit is
 *  summed (the list dedupes by name, so unmerged rows would silently lose amounts). */
export function mergeRecipeIngredients(
  recipes: { namn: string; ingredienser: { vara: string; mangd: number; enhet: string }[] }[],
): { vara: string; amount: string; source: string }[] {
  const byName = new Map<string, { vara: string; units: Map<string, number>; sources: Set<string> }>()
  for (const recipe of recipes) {
    for (const ing of recipe.ingredienser) {
      const key = ing.vara.trim().toLowerCase()
      const row = byName.get(key) ?? { vara: ing.vara, units: new Map<string, number>(), sources: new Set<string>() }
      row.units.set(ing.enhet, (row.units.get(ing.enhet) ?? 0) + ing.mangd)
      row.sources.add(recipe.namn)
      byName.set(key, row)
    }
  }
  return [...byName.values()].map(row => ({
    vara: row.vara,
    amount: [...row.units].map(([enhet, mangd]) => formatAmount(mangd, enhet)).join(' + '),
    source: [...row.sources].join(', '),
  }))
}
