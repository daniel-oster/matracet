import { useState, useEffect, useMemo } from 'react'
import { OPENED_FROM_LIVET, goToLivet, stripDeepLinkParams } from './lib/livetLink'
import { getISOWeekString } from './lib/isoWeek'
import { WeekMenu, EatersData, RecipeIndex, RecipeIndexEntry, DayMeal, WeekNote, ScreenName } from './types'
import type { HistoryEntry, HistoryFile } from './types/history'
import type { FeedbackFile, FeedbackStore } from './types/feedback'
import type { TaskLogFile } from './types/taskLog'
import type { Meal, MealsFile } from './types/meal'
import { resolveWeekDayMealSlug } from './lib/mealResolve'
import { migrateWeekPlanV2 } from './hooks/useWeekPlan'
import { migrateStashDishesToPool } from './hooks/useMealPool'
import Hub from './components/Hub'
import VeckanView from './components/views/VeckanView'
import HandlaView from './components/views/HandlaView'
import ReceptView from './components/views/ReceptView'
import FamiljView from './components/views/FamiljView'
import AnteckningarView from './components/views/AnteckningarView'
import FyndView from './components/views/FyndView'
import BevakaView from './components/views/BevakaView'
import SkafferiView from './components/views/SkafferiView'
import HistorikView from './components/views/HistorikView'
import HanteraView from './components/views/HanteraView'
import NyttView from './components/views/NyttView'
import FestView from './components/views/FestView'
import RecipeOverlay from './components/RecipeOverlay'
import FloatingNav from './components/FloatingNav'
import { resolvePresenceRange, addDays } from './presence/resolver'
import { useSchedule } from './hooks/useSchedule'
import { fetchPrivateJson } from './lib/privateData'
import type { DayPlan } from './presence/types'
import { mergeFeedbackBaseline, migrateFeedbackV1 } from './hooks/useFeedback'
import { useLocalMeals, mergeLocalMeals } from './hooks/useLocalMeals'
import { pruneSyncTasks } from './hooks/useSyncTasks'
import { applyTaskOutcome } from './lib/syncTaskOutcomes'
import { hydrateFromSync } from './lib/syncHydration'
import { startSyncPusher, seedKnownSha, adoptRemoteState } from './lib/syncPusher'
import SyncIndicator from './components/SyncIndicator'
import { parseRecipeHash, parseRecipePath, recipePath } from './lib/recipeLink'
import { fetchData } from './lib/dataFetch'
import { hardRefresh } from './lib/hardRefresh'

function dagFromDate(isoDate: string): string {
  const names = ['sondag', 'mandag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lordag']
  return names[new Date(isoDate + 'T00:00:00Z').getUTCDay()]
}

const LINKABLE_SCREENS: ScreenName[] = ['nytt', 'familj', 'hantera', 'fest']

function initialScreen(): ScreenName {
  if (typeof window === 'undefined') return 'hub'
  const vy = new URLSearchParams(window.location.search).get('vy') as ScreenName | null
  return vy && LINKABLE_SCREENS.includes(vy) ? vy : 'hub'
}

/** The screen this load was opened on, when Livet opened it. */
const LIVET_ENTRY: ScreenName | null = OPENED_FROM_LIVET ? initialScreen() : null

export default function App() {
  const [rollingDays, setRollingDays] = useState<DayMeal[]>([])
  const [rollingLunches, setRollingLunches] = useState<DayMeal[]>([])
  const [weekNotes, setWeekNotes] = useState<WeekNote[]>([])
  const [weekLabel, setWeekLabel] = useState('')
  const [eaters, setEaters] = useState<EatersData | null>(null)
  const [recipeIndex, setRecipeIndex] = useState<RecipeIndexEntry[]>([])
  const [meals, setMeals] = useState<Meal[]>([])
  const schedule = useSchedule()
  // No schedule (no token, no access, still loading) → no day plans: every consumer already
  // treats a missing plan as "unknown attendance" and keeps asking for a meal.
  const dayPlans = useMemo<DayPlan[]>(() => {
    const first = rollingDays[0]?.datum
    return schedule.store && first ? resolvePresenceRange(first, addDays(first, 6), schedule.store) : []
  }, [schedule.store, rollingDays])
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([])
  // Set when the boot fetch for the app's hard-required file (recipes/_index.json) fails — without this, a failed request left the app stuck on
  // "Laddar…" forever with no way to recover short of a manual reload. `reloadAttempt`
  // re-runs the boot effect below when the retry button is tapped.
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadAttempt, setReloadAttempt] = useState(0)
  // A tapped push notification opens /matracet/?vy=nytt (public/sw.js), and Livet's settings
  // links open ?vy=familj|hantera&fran=livet — start on that screen.
  const [screen, setScreen] = useState<ScreenName>(initialScreen)
  const [screenHistory, setScreenHistory] = useState<ScreenName[]>([])
  // …and drop ?vy=/&fran= once read, so a later ⟳ reload doesn't jump back.
  useEffect(stripDeepLinkParams, [])
  // A shared recipe link (/matracet/recept/<slug>/, or an old #recept/<slug> hash link) opens
  // the overlay straight away on boot — see src/lib/recipeLink.ts for why it's a real path now.
  const [overlaySlug, setOverlaySlug] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    return (
      parseRecipePath(window.location.pathname, import.meta.env.BASE_URL) ??
      parseRecipeHash(window.location.hash)
    )
  })
  const { localMeals } = useLocalMeals()
  // Overlays locally added/edited meals (Planera's "add meal"/"edit meal" flow — see
  // CLAUDE.md's "Meals as the plannable unit" section) onto the git-tracked list at read
  // time, so every screen that receives `meals` sees them without its own merge logic.
  const mergedMeals = useMemo(() => mergeLocalMeals(meals, localMeals), [meals, localMeals])

  // One-time stash-dish → meal-pool migration (2026-08 Planera redesign, issue #93) —
  // independent of the static-data fetch below, since it only reads/writes localStorage.
  useEffect(() => { migrateStashDishesToPool() }, [])

  // Keep the location path in step with whichever recipe is open, so the address bar always
  // holds a link worth sharing (and a link crawler gets a real per-recipe file — see
  // scripts/build-recipe-pages.mjs). replaceState (not pushState) deliberately: it doesn't fire
  // popstate/hashchange, so the listener below can't loop back into this effect, and
  // opening/closing recipes doesn't pile up back-stack entries. This also drops any leftover
  // #recept/<slug> hash from an old-style link, since the new URL is written wholesale.
  useEffect(() => {
    const want = recipePath(overlaySlug, import.meta.env.BASE_URL)
    if (window.location.pathname === want) return
    window.history.replaceState(null, '', `${want}${window.location.search}`)
  }, [overlaySlug])

  // The other direction: an old #recept/<slug> link pasted into the address bar of an
  // already-open tab, or a back/forward navigation across hashes.
  useEffect(() => {
    function onHashChange() { setOverlaySlug(parseRecipeHash(window.location.hash)) }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    setLoadError(null)
    const today = new Date().toISOString().slice(0, 10)
    const windowDates = Array.from({ length: 7 }, (_, i) => addDays(today, i))
    const weeksNeeded = [...new Set(windowDates.map(getISOWeekString))]

    // The household's own files (eaters, ratings, eating log, week menus, task receipts) live in
    // the private repo livet-data and are fetched with the device's token. No token / no access
    // / offline-with-no-cache → null, and the app runs on the public data alone (recipes,
    // meals, offers) — an empty week and no eaters instead of a stuck "Laddar…".
    const priv = <T,>(path: string): Promise<T | null> => fetchPrivateJson<T>(path).then(r => r.data)

    const weekFetches = weeksNeeded.map(w => priv<WeekMenu>(`matracet/weeks/${w}.json`))

    Promise.all([
      // The only file the app genuinely cannot start without — a failure here must surface as a
      // real error state (see the .catch on the whole Promise.all below), not fall back to null.
      // (eaters.json used to be the second one; without a token it is now simply empty.)
      priv<EatersData>('matracet/eaters.json').then(d => d ?? { eaters: [] }),
      fetchData('/matracet/data/recipes/_index.json').then(r => {
        if (!r.ok) throw new Error(`recipes/_index.json fetch failed: ${r.status}`)
        return r.json() as Promise<RecipeIndex>
      }),
      fetchData('/matracet/data/meals.json').then(r => r.ok ? r.json() as Promise<MealsFile> : null).catch(() => null),
      priv<HistoryFile>('matracet/history.json'),
      priv<FeedbackFile>('matracet/feedback.json'),
      priv<TaskLogFile>('matracet/task-log.json'),
      ...weekFetches,
    ]).then(([eatersData, indexData, mealsData, historyData, feedbackData, taskLogData, ...weekResults]: [EatersData, RecipeIndex, MealsFile | null, HistoryFile | null, FeedbackFile | null, TaskLogFile | null, ...(WeekMenu | null)[]]) => {
      setEaters(eatersData)
      setRecipeIndex(indexData.recipes)
      const mealsList = mealsData?.meals ?? []
      setMeals(mealsList)
      // v2 weekplan overrides carried a display name rather than a mealSlug link — this
      // needs the meal library loaded first to match names/alias, so it runs here rather
      // than at module load. See CLAUDE.md's "Meals as the plannable unit" section.
      migrateWeekPlanV2(mealsList)
      // Must run before mergeFeedbackBaseline below — migrateFeedbackV1 only migrates when
      // the v2 store is still empty, so a baseline merge landing first would look like
      // "already migrated" and silently strand this device's real v1 ratings unread.
      migrateFeedbackV1(mealsList, indexData.recipes)
      setHistoryEntries(historyData?.entries ?? [])
      // Tolerant unwrap — mirrors scripts/build-brief.ts's handling of this same file,
      // in case it's ever a bare feedback map instead of the { feedback: {...} } wrapper.
      const feedbackBaseline = feedbackData?.feedback ?? (feedbackData as unknown as FeedbackStore | null)
      if (feedbackBaseline) mergeFeedbackBaseline(feedbackBaseline)

      // Sync task acknowledgment (see CLAUDE.md's "GitHub-backed auto-sync" Phase 5) — like
      // the feedback baseline above, task-log.json is a git-tracked file (in livet-data) every
      // device fetches directly, not something routed through device-sync.
      if (taskLogData?.entries?.length) {
        for (const entry of taskLogData.entries) applyTaskOutcome(entry)
        pruneSyncTasks(new Set(taskLogData.entries.map(e => e.id)))
      }

      const dayMap = new Map<string, DayMeal>()
      const lunchMap = new Map<string, DayMeal>()
      for (const weekData of weekResults) {
        if (weekData) {
          for (const day of weekData.middagar) dayMap.set(day.datum, day)
          for (const lunch of weekData.luncher ?? []) lunchMap.set(lunch.datum, lunch)
        }
      }

      // matracet/weeks/*.json (livet-data) is historical free text (see CLAUDE.md's "Week menus"
      // section) — resolve each day's `recept` name to a mealSlug, without touching those
      // files themselves. See resolveWeekDayMealSlug's own doc comment for why every
      // dish-day must get one, not just meals.json-matched ones.
      function withMealSlug(day: DayMeal): DayMeal {
        const mealSlug = resolveWeekDayMealSlug(day, mealsList)
        return mealSlug ? { ...day, mealSlug } : day
      }

      const days = windowDates.map(date =>
        withMealSlug(dayMap.get(date) ?? { dag: dagFromDate(date), datum: date, recept: null }),
      )
      setRollingDays(days)

      const lunches = windowDates.map(date =>
        withMealSlug(lunchMap.get(date) ?? { dag: dagFromDate(date), datum: date, recept: null }),
      )
      setRollingLunches(lunches)

      const primaryWeek = weekResults[0]
      setWeekNotes(primaryWeek?.anteckningar ?? [])

      const todayWeek = getISOWeekString(today)
      const todayDate = new Date(today + 'T00:00:00Z')
      const month = todayDate.toLocaleDateString('sv-SE', { month: 'long' })
      const [year, isoWeek] = todayWeek.split('-W')
      setWeekLabel(`${month.charAt(0).toUpperCase() + month.slice(1)} ${year} · Vecka ${isoWeek}`)

    }).catch(err => {
      console.error('[matracet] boot data load failed:', err)
      setLoadError(err instanceof Error ? err.message : String(err))
    })
  }, [reloadAttempt])

  // GitHub-sync hydration (see CLAUDE.md's "GitHub-backed auto-sync" section) — a fully
  // independent effect on purpose: it never sets any state the loading gate below depends
  // on, so a slow or failing device-sync fetch can't add a second way for "Laddar…" to spin
  // forever. No token → hydrateFromSync resolves immediately with zero network calls.
  useEffect(() => {
    hydrateFromSync().then(outcome => {
      if (outcome.status === 'applied') {
        console.info('[matracet sync] hydrated from device-sync', outcome.decisions)
      } else if (outcome.status === 'error') {
        console.warn('[matracet sync] hydration failed:', outcome.reason)
      }
      // Hand the already-fetched state to the pusher so its first push this session doesn't
      // pay for a second, redundant discovery-and-merge fetch, and so its "skip a no-op
      // push" guard is warm from boot (see seedKnownSha's own doc).
      if (outcome.sha !== undefined) seedKnownSha(outcome.sha, outcome.storesKey)
    })
  }, [])

  // Auto-push (see CLAUDE.md's "GitHub-backed auto-sync" section) — independent of both
  // effects above for the same reason hydration is: it must never block app boot. No token
  // stored → every push attempt no-ops with zero network calls (pushState's own guard).
  useEffect(() => startSyncPusher(), [])

  // Fetch other devices' changes whenever the app comes back to the foreground — a
  // home-screen app on iOS is usually resumed, not reloaded, so boot-time hydration alone
  // would leave it showing stale data until a manual reload. Throttled so flicking between
  // apps doesn't hammer GitHub.
  useEffect(() => {
    let lastAt = Date.now()
    function onVisible() {
      if (document.visibilityState !== 'visible' || Date.now() - lastAt < 30_000) return
      lastAt = Date.now()
      hydrateFromSync().then(outcome => {
        if (outcome.sha !== undefined) adoptRemoteState(outcome.sha, outcome.storesKey)
      })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  if (loadError !== null) {
    return (
      <div className="app-loading app-load-error">
        <p>Kunde inte ladda appen. Kontrollera internetanslutningen.</p>
        <p className="app-load-error-detail">{loadError}</p>
        <button type="button" onClick={() => setReloadAttempt(n => n + 1)}>Försök igen</button>
        <button type="button" onClick={hardRefresh}>⟳ Hämta senaste versionen</button>
      </div>
    )
  }

  if (!eaters || rollingDays.length === 0) {
    return <div className="app-loading">Laddar…</div>
  }

  function navigate(next: ScreenName) {
    if (next === screen) return
    if (next === 'hub') {
      setScreenHistory([])
      setScreen('hub')
      return
    }
    setScreenHistory(prev => [...prev, screen])
    setScreen(next)
  }

  const toHub = () => navigate('hub')
  // A screen Livet opened goes back to Livet rather than to Matracet's own hub.
  const backFrom = (s: ScreenName) => (LIVET_ENTRY === s && screenHistory.length === 0 ? goToLivet : toHub)

  function goBack() {
    setScreenHistory(prev => {
      if (prev.length === 0) {
        setScreen('hub')
        return prev
      }
      const next = [...prev]
      const last = next.pop() as ScreenName
      setScreen(last)
      return next
    })
  }

  return (
    <div className="app-shell">
      {screen === 'hub' && (
        <Hub
          weekLabel={weekLabel}
          rollingDays={rollingDays}
          recipeIndex={recipeIndex}
          meals={mergedMeals}
          dayPlans={dayPlans}
          scheduleMissing={schedule.status !== 'loading' && schedule.store === null}
          onNavigate={navigate}
          onOpenRecipe={setOverlaySlug}
        />
      )}
      {screen === 'veckan' && (
        <VeckanView
          onBack={toHub}
          weekLabel={weekLabel}
          rollingDays={rollingDays}
          rollingLunches={rollingLunches}
          dayPlans={dayPlans}
          periods={schedule.periods}
          eaters={eaters.eaters}
          recipeIndex={recipeIndex}
          meals={mergedMeals}
          history={historyEntries}
          onOpenRecipe={setOverlaySlug}
        />
      )}
      {screen === 'handla' && <HandlaView onBack={toHub} />}
      {screen === 'recept' && (
        <ReceptView onBack={toHub} recipeIndex={recipeIndex} meals={mergedMeals} eaters={eaters.eaters} onOpenRecipe={setOverlaySlug} />
      )}
      {screen === 'familj' && (
        <FamiljView
          onBack={backFrom('familj')}
          eaters={eaters.eaters}
          dayPlans={dayPlans}
          schedule={schedule.store}
          rollingDays={rollingDays}
          rollingLunches={rollingLunches}
          recipeIndex={recipeIndex}
          meals={mergedMeals}
        />
      )}
      {screen === 'anteckningar' && (
        <AnteckningarView onBack={toHub} weekNotes={weekNotes} />
      )}
      {screen === 'fynd' && <FyndView onBack={toHub} />}
      {screen === 'bevaka' && <BevakaView onBack={toHub} />}
      {screen === 'skafferi' && (
        <SkafferiView onBack={toHub} recipeIndex={recipeIndex} meals={mergedMeals} eaters={eaters.eaters} onOpenRecipe={setOverlaySlug} />
      )}
      {screen === 'historik' && (
        <HistorikView
          onBack={toHub}
          entries={historyEntries}
          eaters={eaters.eaters}
          recipeIndex={recipeIndex}
          onOpenRecipe={setOverlaySlug}
        />
      )}
      {screen === 'fest' && <FestView onBack={toHub} recipeIndex={recipeIndex} onOpenRecipe={setOverlaySlug} />}
      {screen === 'hantera' && <HanteraView onBack={backFrom('hantera')} />}
      {screen === 'nytt' && <NyttView onBack={toHub} onNavigate={navigate} />}

      {screen !== 'hub' && !overlaySlug && (
        <FloatingNav
          currentScreen={screen}
          hasHistory={screenHistory.length > 0}
          onBack={goBack}
          onHub={toHub}
          onNavigate={navigate}
        />
      )}

      {overlaySlug && (
        <RecipeOverlay slug={overlaySlug} onClose={() => setOverlaySlug(null)} />
      )}

      {!overlaySlug && screen !== 'hantera' && <SyncIndicator onOpenSettings={() => navigate('hantera')} />}
    </div>
  )
}
