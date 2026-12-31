import { useState } from 'react'
import { DayMeal, RecipeIndexEntry, ScreenName } from '../types'
import { LIVET_URL } from '../lib/livetLink'
import type { Meal } from '../types/meal'
import { useWeekPlan, applyOverride } from '../hooks/useWeekPlan'
import type { DayPlan } from '../presence/types'
import { hardRefresh } from '../lib/hardRefresh'
import BevakaGlance from './BevakaGlance'

const DAY_NAMES: Record<string, string> = {
  mandag: 'Måndag', tisdag: 'Tisdag', onsdag: 'Onsdag',
  torsdag: 'Torsdag', fredag: 'Fredag', lordag: 'Lördag', sondag: 'Söndag',
}

const MER_KEY = 'matracet:hub-mer-open:v1'

function readMerOpen(): boolean {
  try { return localStorage.getItem(MER_KEY) === '1' } catch { return false }
}

function todayLabel(): string {
  const label = new Date().toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function categoryEmoji(kategorier: string[]): string {
  if (kategorier.includes('vegansk')) return '🌱'
  if (kategorier.includes('vegetarisk')) return '🥚'
  if (kategorier.includes('fisk')) return '🐟'
  if (kategorier.includes('kott')) return '🥩'
  return '🍽️'
}

interface Props {
  weekLabel: string
  rollingDays: DayMeal[]
  recipeIndex: RecipeIndexEntry[]
  meals: Meal[]
  dayPlans: DayPlan[]
  /** The private data couldn't be loaded (no token / no access): no schedule, eating windows or eaters. */
  scheduleMissing?: boolean
  onNavigate: (screen: ScreenName) => void
  onOpenRecipe: (slug: string) => void
}

export default function Hub({ weekLabel, rollingDays, recipeIndex, meals, dayPlans, scheduleMissing, onNavigate, onOpenRecipe }: Props) {
  const [merOpen, setMerOpen] = useState(readMerOpen)
  const setMer = (open: boolean) => {
    setMerOpen(open)
    try { localStorage.setItem(MER_KEY, open ? '1' : '0') } catch { /* ignore */ }
  }
  const { getOverride, getAttendance } = useWeekPlan()
  const rawTonight = rollingDays[0]
  const tonight = rawTonight
    ? applyOverride(rawTonight, getOverride(rawTonight.datum, 'dinner'), meals, recipeIndex, getAttendance(rawTonight.datum, 'dinner'))
    : undefined
  const tonightRecipe = tonight?.receptSlug ? recipeIndex.find(r => r.slug === tonight.receptSlug) : undefined
  const tonightPlan = tonight ? dayPlans.find(p => p.date === tonight.datum) : undefined

  return (
    <div className="hub">
      <div className="hub-topbar">
        <div>
          <div className="hub-hello">Veckans matsedel</div>
          <div className="hub-title">Matracet</div>
        </div>
        <div className="hub-topbar-right">
          <div>
            <div className="hub-today-label">{todayLabel()}</div>
            <div className="hub-week-label">{weekLabel}</div>
          </div>
          <button
            className="hub-refresh-btn"
            onClick={hardRefresh}
            title="Hämta senaste versionen av appen och dess data (rensar inte dina sparade val)"
          >
            ⟳
          </button>
        </div>
      </div>

      <div className="hub-pad">
        {scheduleMissing && (
          <button className="hub-note" onClick={() => onNavigate('hantera')}>
            Familjedata saknas – lägg in token i Hantera appen för schema, närvaro och kost.
          </button>
        )}
        {tonight && (
          <div
            className="glance"
            onClick={() => (tonight.receptSlug ? onOpenRecipe(tonight.receptSlug) : onNavigate('veckan'))}
          >
            {tonightRecipe?.bildUrl ? (
              <img src={tonightRecipe.bildUrl} alt="" />
            ) : (
              <div className="glance-ph">{tonight.recept ? categoryEmoji(tonightRecipe?.kategorier ?? []) : '🍽️'}</div>
            )}
            <div className="glance-body">
              <div className="glance-eye">Ikväll · {DAY_NAMES[tonight.dag] ?? tonight.dag}</div>
              <div className="glance-dish">{tonight.recept ?? tonight.anteckning ?? 'Inget planerat'}</div>
              {tonightRecipe && (
                <div className="glance-meta">
                  {categoryEmoji(tonightRecipe.kategorier)} {tonightRecipe.tid_min} min
                  {tonightPlan && ` · ${tonightPlan.portions} port.`}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="hub-primaries">
          <button className="hub-primary" onClick={() => onNavigate('veckan')}>
            <span className="hub-primary-icon">🗓️</span>
            <span>
              <div className="hub-primary-title">Veckan</div>
              <div className="hub-primary-sub">Planera och se veckan</div>
            </span>
            <span className="hub-primary-arrow">→</span>
          </button>
          <button className="hub-primary" onClick={() => onNavigate('handla')}>
            <span className="hub-primary-icon">🛒</span>
            <span>
              <div className="hub-primary-title">Handla</div>
              <div className="hub-primary-sub">Inköpslistan</div>
            </span>
            <span className="hub-primary-arrow">→</span>
          </button>
          <button className="hub-primary" onClick={() => onNavigate('recept')}>
            <span className="hub-primary-icon">📖</span>
            <span>
              <div className="hub-primary-title">Recept</div>
              <div className="hub-primary-sub">Alla recept</div>
            </span>
            <span className="hub-primary-arrow">→</span>
          </button>
        </div>

        <button className="hub-primary hub-primary--fest" onClick={() => onNavigate('fest')}>
          <span className="hub-primary-icon">🥂</span>
          <span>
            <div className="hub-primary-title">Festmiddag</div>
            <div className="hub-primary-sub">Hela menyer, t.ex. nyår</div>
          </span>
          <span className="hub-primary-arrow">→</span>
        </button>

        <BevakaGlance onOpen={() => onNavigate('bevaka')} />

        <button
          className="hub-mer-toggle"
          aria-expanded={merOpen}
          onClick={() => setMer(!merOpen)}
        >
          <span>Mer</span>
          <span className="hub-mer-chev">{merOpen ? '▾' : '▸'}</span>
        </button>

        {merOpen && (
        <div className="hub-grid">
          <Tile em="🧺" tn="Skafferi" ts="råvaror & idéer" onClick={() => onNavigate('skafferi')} />
          <Tile em="🏷️" tn="Fynd" ts="veckans erbjudanden" onClick={() => onNavigate('fynd')} />
          <Tile em="👨‍👧‍👧" tn="Familj" ts="schema & profiler" onClick={() => onNavigate('familj')} />
          <Tile em="🔔" tn="Bevaka" ts="bulk-fynd" onClick={() => onNavigate('bevaka')} />
          <Tile em="📝" tn="Anteckningar" ts="idéer & noteringar" onClick={() => onNavigate('anteckningar')} />
          <Tile em="📜" tn="Historik" ts="vad vi ätit" onClick={() => onNavigate('historik')} />
          <Tile em="📣" tn="Nytt" ts="veckans uppdateringar" onClick={() => onNavigate('nytt')} />
          <Tile em="⚙️" tn="Hantera appen" ts="synk, notiser & export" onClick={() => onNavigate('hantera')} />
          <Tile em="🌿" tn="Livet" ts="läget, familjen & schema" onClick={() => window.location.assign(LIVET_URL)} />
        </div>
        )}
      </div>
    </div>
  )
}

function Tile({ em, tn, ts, onClick }: { em: string; tn: string; ts: string; onClick: () => void }) {
  return (
    <button className="hub-tile" onClick={onClick}>
      <span className="hub-tile-em">{em}</span>
      <span>
        <div className="hub-tile-name">{tn}</div>
        <div className="hub-tile-sub">{ts}</div>
      </span>
    </button>
  )
}
