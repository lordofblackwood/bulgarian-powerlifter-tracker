import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Icon } from '../components/Icon'
import { TRAINING_GUIDANCE } from '../domain/program'
import type { WeeklyProgram } from '../domain/types'
import type { SetupDraft } from '../storage/localState'

interface AboutScreenProps {
  draft: SetupDraft
  program?: WeeklyProgram
  onEditSetup: () => void
  onErase: () => void
  onNotify: (message: string) => void
}

export function AboutScreen({ draft, program, onEditSetup, onErase, onNotify }: AboutScreenProps) {
  const [confirmErase, setConfirmErase] = useState(false)
  const eraseTriggerRef = useRef<HTMLButtonElement>(null)
  const eraseDialogRef = useRef<HTMLDivElement>(null)
  const keepDataButtonRef = useRef<HTMLButtonElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const guidance = program?.guidance ?? TRAINING_GUIDANCE

  useEffect(() => {
    if (!confirmErase) return

    const returnFocus = returnFocusRef.current
    keepDataButtonRef.current?.focus()

    return () => {
      if (returnFocus?.isConnected) {
        returnFocus.focus()
      } else {
        eraseTriggerRef.current?.focus()
      }
    }
  }, [confirmErase])

  const openEraseConfirmation = () => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : eraseTriggerRef.current
    setConfirmErase(true)
  }

  const handleEraseDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setConfirmErase(false)
      return
    }

    if (event.key !== 'Tab') return

    const dialog = eraseDialogRef.current
    if (!dialog) return

    const focusableElements = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.getAttribute('aria-hidden') !== 'true' && !element.hasAttribute('hidden'))

    const firstFocusable = focusableElements[0]
    const lastFocusable = focusableElements.at(-1)
    if (!firstFocusable || !lastFocusable) {
      event.preventDefault()
      dialog.focus()
      return
    }

    const activeElement = document.activeElement
    if (event.shiftKey && (activeElement === firstFocusable || !dialog.contains(activeElement))) {
      event.preventDefault()
      lastFocusable.focus()
    } else if (!event.shiftKey && activeElement === lastFocusable) {
      event.preventDefault()
      firstFocusable.focus()
    }
  }

  const checkForUpdate = async () => {
    if (!('serviceWorker' in navigator)) {
      onNotify('Service workers are not available in this browser.')
      return
    }

    try {
      const registration = await navigator.serviceWorker.getRegistration()
      if (!registration) {
        onNotify('Offline mode activates after the production app is installed.')
        return
      }
      await registration.update()
      onNotify('Update check complete.')
    } catch {
      onNotify('Could not check for an update while offline.')
    }
  }

  return (
    <section aria-labelledby="about-heading">
      <h1 className="screen-heading" id="about-heading">Settings + about</h1>

      <div className="load-rail settings-rail">
        <section className="rail-section settings-section">
          <h2 className="section-title">Training settings</h2>
          <ul className="settings-list">
            <li className="settings-row"><span>Unit</span><span className="settings-row__value">{draft.unit}</span></li>
            <li className="settings-row"><span>Smallest load increment</span><span className="settings-row__value">{draft.loadingIncrement} {draft.unit}</span></li>
            <li className="settings-row"><span>Training days</span><span className="settings-row__value">{draft.trainingDays}</span></li>
          </ul>
          <button className="outline-button" onClick={onEditSetup} type="button"><Icon name="edit" size={21} /> Edit setup</button>
        </section>

        <section className="rail-section settings-section">
          <h2 className="section-title">Your data</h2>
          <p className="settings-section__intro">Your lifts, program, and completion history stay in this browser. No training data leaves this device.</p>
          {confirmErase ? (
            <div
              aria-describedby="erase-description"
              aria-labelledby="erase-title"
              aria-modal="true"
              className="confirm-panel"
              onKeyDown={handleEraseDialogKeyDown}
              ref={eraseDialogRef}
              role="alertdialog"
              tabIndex={-1}
            >
              <strong id="erase-title">Erase this saved week?</strong>
              <p id="erase-description">This removes your best sets, program, and checked sets from this browser.</p>
              <div className="confirm-panel__actions">
                <button className="outline-button" onClick={() => setConfirmErase(false)} ref={keepDataButtonRef} type="button">Keep my data</button>
                <button className="danger-button" onClick={onErase} type="button"><Icon name="trash" size={20} /> Erase now</button>
              </div>
            </div>
          ) : (
            <button className="danger-button" onClick={openEraseConfirmation} ref={eraseTriggerRef} type="button"><Icon name="trash" size={21} /> Erase all local data</button>
          )}
        </section>

        <section className="rail-section settings-section">
          <h2 className="section-title">Training rules</h2>
          <ul className="rules-list">
            {guidance.map((rule) => <li key={rule}>{rule}</li>)}
          </ul>
        </section>

        <section className="rail-section settings-section">
          <h2 className="section-title">About this program</h2>
          <p className="settings-section__intro">A conservative, Bulgarian-inspired week built from your recent best sets. It is not medical advice and does not replace a qualified coach.</p>
          <p className="version-line">Bulgarian Powerlifting 2.0 Lite · v1.0</p>
          <div className="offline-line">
            <Icon name="check" size={24} />
            <span>Offline ready after first production load</span>
            <button className="text-button" onClick={() => void checkForUpdate()} type="button">Check for update <Icon name="chevron" size={17} /></button>
          </div>
        </section>
      </div>
    </section>
  )
}
