import type { CSSProperties } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'

const promptStyle = {
  position: 'fixed',
  right: 'max(1rem, env(safe-area-inset-right))',
  bottom: 'calc(94px + env(safe-area-inset-bottom))',
  left: 'max(1rem, env(safe-area-inset-left))',
  zIndex: 1000,
  display: 'grid',
  gap: '0.75rem',
  maxWidth: '30rem',
  marginInline: 'auto',
  padding: '1rem',
  color: '#f8fafc',
  background: '#12171c',
  border: '1px solid #475569',
  borderRadius: '1rem',
  boxShadow: '0 1rem 3rem rgb(0 0 0 / 35%)',
} satisfies CSSProperties

const actionRowStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
  gap: '0.5rem',
} satisfies CSSProperties

const buttonStyle = {
  minHeight: '44px',
  padding: '0.65rem 1rem',
  color: '#f8fafc',
  background: 'transparent',
  border: '1px solid #64748b',
  borderRadius: '0.7rem',
  font: 'inherit',
  fontWeight: 700,
  cursor: 'pointer',
} satisfies CSSProperties

const primaryButtonStyle = {
  ...buttonStyle,
  color: '#0b0f14',
  background: '#c8ff43',
  borderColor: '#c8ff43',
} satisfies CSSProperties

export function PwaPrompt() {
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error) {
      console.error('Service worker registration failed.', error)
    },
  })

  if (!offlineReady && !needRefresh) {
    return null
  }

  const dismiss = () => {
    setOfflineReady(false)
    setNeedRefresh(false)
  }

  const installUpdate = () => {
    void updateServiceWorker(true).catch((error: unknown) => {
      console.error('The app update could not be installed.', error)
    })
  }

  return (
    <aside aria-atomic="true" aria-live="polite" className="pwa-prompt" role="status" style={promptStyle}>
      <div>
        <strong>{needRefresh ? 'Update available' : 'Ready for offline use'}</strong>
        <div>
          {needRefresh
            ? 'A new version is ready. Update when you are between sets.'
            : 'Your saved week is now available without a network connection.'}
        </div>
      </div>
      <div style={actionRowStyle}>
        {needRefresh ? (
          <button onClick={installUpdate} style={primaryButtonStyle} type="button">
            Update now
          </button>
        ) : null}
        <button onClick={dismiss} style={buttonStyle} type="button">
          {needRefresh ? 'Later' : 'Dismiss'}
        </button>
      </div>
    </aside>
  )
}
