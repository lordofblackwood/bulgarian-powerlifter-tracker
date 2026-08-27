import { Icon, type IconName } from './Icon'

export type AppScreen = 'today' | 'history' | 'settings'

export interface BottomNavProps {
  active: AppScreen
  onChange: (screen: AppScreen) => void
}

const NAV_ITEMS: ReadonlyArray<{ id: AppScreen; label: string; icon: IconName }> = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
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
              <Icon name={item.icon} size={25} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
