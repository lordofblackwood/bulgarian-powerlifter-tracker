import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BottomNav, type AppScreen } from './components/BottomNav'
import { Icon } from './components/Icon'
import { PwaPrompt } from './components/PwaPrompt'
import { generateProgram } from './domain/program'
import type { GenerateProgramInput, GeneratedTrainingDay, WeeklyProgram } from './domain/types'
import { AboutScreen } from './screens/AboutScreen'
import { ProgramScreen } from './screens/ProgramScreen'
import { SetupScreen } from './screens/SetupScreen'
import { cloneDefaultDraft, eraseLocalState, loadLocalState, saveLocalState, type LocalAppState, type SetupDraft } from './storage/localState'

function setIdsForDay(day: GeneratedTrainingDay): string[] {
  return [
    ...day.lifts.flatMap((lift) => [
      ...lift.warmups.map((set) => set.id),
      lift.topSingle.id,
      ...lift.backoff.sets.map((set) => set.id),
    ]),
    ...day.accessories.flatMap((accessory) => accessory.sets.map((set) => set.id)),
  ]
}

function draftMatchesProgram(draft: SetupDraft, program: WeeklyProgram): boolean {
  if (
    draft.unit !== program.unit ||
    draft.trainingDays !== program.trainingDays ||
    draft.preferredFirstDay !== program.preferredFirstDay ||
    Number(draft.loadingIncrement) !== program.loadingIncrement ||
    draft.lowerBodySport !== program.lowerBodySport
  ) return false

  return (['squat', 'bench', 'deadlift'] as const).every((lift) => {
    const draftSet = draft.bestSets[lift]
    const savedSet = program.bestSets[lift]
    return (
      Number(draftSet.weight) === savedSet.weight &&
      Number(draftSet.reps) === savedSet.reps &&
      (draftSet.date || undefined) === savedSet.date &&
      draftSet.competitionStyle === Boolean(savedSet.competitionStyle)
    )
  })
}

export default function App() {
  const [appState, setAppState] = useState<LocalAppState>(loadLocalState)
  const [screen, setScreen] = useState<AppScreen>(() => appState.program ? 'program' : 'setup')
  const [toast, setToast] = useState('')
  const skipNextSave = useRef(false)

  useEffect(() => {
    if (skipNextSave.current) {
      skipNextSave.current = false
      return
    }
    saveLocalState(appState)
  }, [appState])

  useEffect(() => {
    if (!toast) return
    const timeout = window.setTimeout(() => setToast(''), 3200)
    return () => window.clearTimeout(timeout)
  }, [toast])

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
      window.scrollTo({ top: 0, left: 0 })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [screen])

  const changeScreen = (next: AppScreen) => {
    if (next === 'program' && !appState.program) return
    setScreen(next)
  }

  const generateWeek = (input: GenerateProgramInput) => {
    const program = generateProgram(input)
    setAppState((current) => ({
      ...current,
      program,
      completion: {},
      selectedDay: 0,
    }))
    setScreen('program')
    setToast('Your week is ready and saved locally.')
  }

  const toggleSet = (id: string, complete: boolean) => {
    setAppState((current) => ({
      ...current,
      completion: { ...current.completion, [id]: complete },
    }))
  }

  const resetDay = (day: GeneratedTrainingDay) => {
    const dayIds = new Set(setIdsForDay(day))
    setAppState((current) => ({
      ...current,
      completion: Object.fromEntries(
        Object.entries(current.completion).filter(([id]) => !dayIds.has(id)),
      ),
    }))
    setToast(`Day ${day.dayNumber} reset.`)
  }

  const resetWeek = () => {
    if (!window.confirm('Reset every checked set in this week? Your program and best sets will stay saved.')) return
    setAppState((current) => ({ ...current, completion: {} }))
    setToast('Entire week reset.')
  }

  const eraseAll = () => {
    skipNextSave.current = true
    eraseLocalState()
    setAppState({
      version: 1,
      draft: cloneDefaultDraft(),
      completion: {},
      selectedDay: 0,
    })
    setScreen('setup')
    setToast('All local training data erased.')
  }

  const estimates =
    appState.program && draftMatchesProgram(appState.draft, appState.program)
      ? appState.program.estimates
      : undefined

  return (
    <div className="app-shell">
      <main className="app-main">
        <header className="app-header">
          <div aria-label="Bulgarian Powerlifting 2.0 Lite" className="brand">
            <span>BP</span><span className="brand__version">2.0</span>
          </div>
          <span className="local-status"><Icon name="lock" size={16} /> Local only</span>
        </header>

        {screen === 'setup' ? (
          <SetupScreen
            draft={appState.draft}
            estimates={estimates}
            onChange={(draft) => setAppState((current) => ({ ...current, draft }))}
            onGenerate={generateWeek}
          />
        ) : null}

        {screen === 'program' && appState.program ? (
          <ProgramScreen
            completion={appState.completion}
            onEditSetup={() => setScreen('setup')}
            onNotify={setToast}
            onResetDay={resetDay}
            onResetWeek={resetWeek}
            onSelectDay={(selectedDay) => setAppState((current) => ({ ...current, selectedDay }))}
            onToggleSet={toggleSet}
            program={appState.program}
            selectedDay={appState.selectedDay}
          />
        ) : null}

        {screen === 'about' ? (
          <AboutScreen
            draft={appState.draft}
            onEditSetup={() => setScreen('setup')}
            onErase={eraseAll}
            onNotify={setToast}
            program={appState.program}
          />
        ) : null}
      </main>

      <BottomNav active={screen} hasProgram={Boolean(appState.program)} onChange={changeScreen} />
      <PwaPrompt />
      {toast ? <div aria-live="polite" className="toast" role="status">{toast}</div> : null}
    </div>
  )
}
