import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export interface ModalDialogProps {
  ariaDescribedBy: string
  ariaLabelledBy: string
  children: ReactNode
  className?: string
  onDismiss: () => void
}

function getFocusableElements(dialog: HTMLDialogElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true')
}

export function ModalDialog({
  ariaDescribedBy,
  ariaLabelledBy,
  children,
  className = '',
  onDismiss,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const onDismissRef = useRef(onDismiss)

  useEffect(() => {
    onDismissRef.current = onDismiss
  }, [onDismiss])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined

    const appRoot = document.getElementById('root')
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const rootWasInert = appRoot?.hasAttribute('inert') ?? false
    const previousAriaHidden = appRoot?.getAttribute('aria-hidden') ?? null
    const previousBodyOverflow = document.body.style.overflow

    try {
      if (!dialog.open && typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    } catch {
      dialog.setAttribute('open', '')
    }

    const initialFocus = dialog.querySelector<HTMLElement>('[data-modal-initial-focus]')
      ?? getFocusableElements(dialog)[0]
      ?? dialog
    initialFocus.focus({ preventScroll: true })

    if (appRoot) {
      appRoot.setAttribute('inert', '')
      appRoot.setAttribute('aria-hidden', 'true')
    }
    document.body.style.overflow = 'hidden'

    return () => {
      if (dialog.open) {
        if (typeof dialog.close === 'function') dialog.close()
        else dialog.removeAttribute('open')
      }

      if (appRoot) {
        if (!rootWasInert) appRoot.removeAttribute('inert')
        if (previousAriaHidden === null) appRoot.removeAttribute('aria-hidden')
        else appRoot.setAttribute('aria-hidden', previousAriaHidden)
      }
      document.body.style.overflow = previousBodyOverflow

      queueMicrotask(() => {
        if (document.querySelector('dialog.modal-dialog[open]')) return
        const returnTarget = previouslyFocused?.isConnected
          ? previouslyFocused
          : document.getElementById('app-main')
        returnTarget?.focus({ preventScroll: true })
      })
    }
  }, [])

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onDismissRef.current()
      return
    }

    if (event.key !== 'Tab') return
    const focusableElements = getFocusableElements(event.currentTarget)
    if (focusableElements.length === 0) {
      event.preventDefault()
      event.currentTarget.focus()
      return
    }

    const first = focusableElements[0]
    const last = focusableElements.at(-1) ?? first
    const activeElement = document.activeElement
    if (event.shiftKey && (activeElement === first || !event.currentTarget.contains(activeElement))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <dialog
      aria-describedby={ariaDescribedBy}
      aria-labelledby={ariaLabelledBy}
      aria-modal="true"
      className={`modal-dialog ${className}`.trim()}
      onCancel={(event) => {
        event.preventDefault()
        onDismissRef.current()
      }}
      onKeyDown={handleKeyDown}
      ref={dialogRef}
      role="alertdialog"
      tabIndex={-1}
    >
      {children}
    </dialog>,
    document.body,
  )
}
