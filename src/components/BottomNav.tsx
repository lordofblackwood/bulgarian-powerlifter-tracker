import { Icon } from './Icon'

export type AppScreen = 'setup' | 'program' | 'about'

interface BottomNavProps {
  active: AppScreen
  hasProgram: boolean
  onChange: (screen: AppScreen) => void
}

const items: Array<{ id: AppScreen; label: string; icon: 'barbell' | 'program' | 'about' }> = [
  { id: 'setup', label: 'Setup', icon: 'barbell' },
  { id: 'program', label: 'Program', icon: 'program' },
  { id: 'about', label: 'About', icon: 'about' },
]

export function BottomNav({ active, hasProgram, onChange }: BottomNavProps) {
  return (
    <nav aria-label="Primary" className="bottom-nav">
      <div className="bottom-nav__inner">
        {items.map((item) => {
          const isActive = item.id === active
          const isDisabled = item.id === 'program' && !hasProgram

          return (
            <button
              aria-current={isActive ? 'page' : undefined}
              className="bottom-nav__item"
              disabled={isDisabled}
              key={item.id}
              onClick={() => onChange(item.id)}
              type="button"
            >
              <span className="bottom-nav__indicator" />
              <Icon name={item.icon} size={27} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
