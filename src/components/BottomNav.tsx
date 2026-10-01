export type AppScreen = 'today' | 'history' | 'settings'

export interface BottomNavProps {
  active: AppScreen
  onChange: (screen: AppScreen) => void
}

const NAV_ITEMS: ReadonlyArray<{ id: AppScreen; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'history', label: 'History' },
  { id: 'settings', label: 'Settings' },
]

export function BottomNav({ active, onChange }: BottomNavProps) {
  return (
    <nav aria-label="Primary" className="bottom-nav">
      <div className="bottom-nav__inner">
        {NAV_ITEMS.map((item) => {
          const isActive = item.id === active

          return (
            <button
              aria-current={isActive ? 'page' : undefined}
              className={`bottom-nav__item${isActive ? ' bottom-nav__item--active' : ''}`}
              key={item.id}
              onClick={() => onChange(item.id)}
              type="button"
            >
              <span aria-hidden="true" className="bottom-nav__indicator" />
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
