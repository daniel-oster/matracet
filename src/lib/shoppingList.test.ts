import { describe, it, expect } from 'vitest'
import { buildShoppingListText, formatOfferWeek, formatShopLine, mergeRecipeIngredients, shoppingAmount } from './shoppingList'

describe('formatShopLine', () => {
  it('appends why and price only when given', () => {
    expect(formatShopLine('400 g Laxfilé')).toBe('400 g Laxfilé')
    expect(formatShopLine('400 g Laxfilé', 'Ugnsbakad lax')).toBe('400 g Laxfilé (Ugnsbakad lax)')
    expect(formatShopLine('Kaffe', 'ICA · Zoégas · 500g', '39:90/st')).toBe('Kaffe (ICA · Zoégas · 500g) — 39:90/st')
  })

  it('folds the offer week into the same parenthetical as why', () => {
    expect(formatShopLine('Kaffe', 'ICA · Zoégas · 500g', '39:90/st', 'v.29 · 2026'))
      .toBe('Kaffe (ICA · Zoégas · 500g, v.29 · 2026) — 39:90/st')
    expect(formatShopLine('Kaffe', undefined, undefined, 'v.29 · 2026')).toBe('Kaffe (v.29 · 2026)')
  })
})

describe('formatOfferWeek', () => {
  it('formats an ISO week as a short label', () => {
    expect(formatOfferWeek('2026-W29')).toBe('v.29 · 2026')
  })
})

describe('buildShoppingListText', () => {
  it('lists every line as one flat list and includes removed items', () => {
    const text = buildShoppingListText({
      weekLabel: 'v.27',
      lines: ['400 g Laxfilé (Ugnsbakad lax)', 'Tandkräm'],
      removedLabels: ['Vitlök'],
    })
    expect(text).toContain('Inköpslista – v.27')
    expect(text).toContain('- 400 g Laxfilé (Ugnsbakad lax)')
    expect(text).toContain('- Tandkräm')
    expect(text).toContain('Bortmarkerat')
    expect(text).toContain('- Vitlök')
  })

  it('shows an empty-list marker when nothing is left', () => {
    const text = buildShoppingListText({ weekLabel: 'v.27', lines: [], removedLabels: [] })
    expect(text).toContain('Listan är tom')
  })
})

describe('mergeRecipeIngredients', () => {
  it('sums the same item and unit across recipes and keeps different units apart', () => {
    const rows = mergeRecipeIngredients([
      { namn: 'A', ingredienser: [{ vara: 'ägg', mangd: 4, enhet: 'st' }, { vara: 'dill', mangd: 1, enhet: 'kruka' }] },
      { namn: 'B', ingredienser: [{ vara: 'Ägg', mangd: 6, enhet: 'st' }, { vara: 'dill', mangd: 2, enhet: 'msk' }] },
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0].amount).toContain('10')
    expect(rows[0].source).toBe('A, B')
    expect(rows[1].amount).toContain('+')
  })
})

describe('shoppingAmount', () => {
  it('rounds up to whole things and fixes plurals', () => {
    expect(shoppingAmount('1.8 burk', 'tångkaviar')).toBe('2 burkar')
    expect(shoppingAmount('0.8 kruka', 'mynta')).toBe('1 kruka')
    expect(shoppingAmount('1 burkar', 'tonfisk')).toBe('1 burk')
    expect(shoppingAmount('0.3 st', 'röd paprika')).toBe('1 st')
    expect(shoppingAmount('15 skivor', 'rostbröd')).toBe('minst 15 skivor')
    expect(shoppingAmount('6 skivor', 'rökt skinka')).toBe('6 skivor')
  })
  it('adds up mixed volumes and leaves unknown text alone', () => {
    expect(shoppingAmount('4.5 dl + 1 msk', 'crème fraîche')).toBe('5 dl')
    expect(shoppingAmount('0.5 msk', 'smör')).toBe('1 msk')
    expect(shoppingAmount('75 g', 'rökt lax')).toBe('75 g')
    expect(shoppingAmount('efter smak', 'salt')).toBe('efter smak')
  })
})
