import type { ReactNode, SVGProps } from 'react'

export type IconName =
  | 'about'
  | 'barbell'
  | 'calendar'
  | 'check'
  | 'chevron'
  | 'clock'
  | 'close'
  | 'copy'
  | 'edit'
  | 'history'
  | 'info'
  | 'lock'
  | 'print'
  | 'program'
  | 'reset'
  | 'settings'
  | 'today'
  | 'trash'
  | 'trophy'
  | 'undo'
  | 'warning'
  | 'x'

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName
  size?: number
}

const paths: Record<IconName, ReactNode> = {
  about: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 10.75v5.5M12 7.6h.01" />
    </>
  ),
  barbell: (
    <>
      <path d="M3 12h18M5.5 7.5v9M8 9v6M16 9v6M18.5 7.5v9" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  chevron: <path d="m8.5 5 7 7-7 7" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  copy: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="1.5" />
      <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-10A1.5 1.5 0 0 0 3 5.5v10A1.5 1.5 0 0 0 4.5 17H8" />
    </>
  ),
  edit: (
    <>
      <path d="m4 16.5-.5 4 4-.5L18.7 8.8l-3.5-3.5L4 16.5Z" />
      <path d="m13.8 6.7 3.5 3.5M4 21h16" />
    </>
  ),
  history: (
    <>
      <path d="M4 8V3m0 0h5M4 3l3.2 3.2A8 8 0 1 1 4 12" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 10.75v5.5M12 7.6h.01" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="10" rx="2" />
      <path d="M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10M12 14v2.5" />
    </>
  ),
  print: (
    <>
      <path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <path d="M7 14h10v7H7zM17.5 11h.01" />
    </>
  ),
  program: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V2.5M15 4V2.5M8.5 9h7M8.5 13h7M8.5 17h4" />
    </>
  ),
  reset: <path d="M4 8V3m0 0h5M4 3l3.4 3.4A8 8 0 1 1 4 12" />,
  settings: (
    <>
      <path d="M4 7h5M15 7h5M4 17h9M19 17h1" />
      <circle cx="12" cy="7" r="3" />
      <circle cx="16" cy="17" r="3" />
    </>
  ),
  today: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" />
      <path d="m8.5 15 2 2 4.5-5" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 3h6l1 4H8l1-4ZM6.5 7l.8 14h9.4l.8-14M10 11v6M14 11v6" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4h8v4a4 4 0 0 1-8 0V4ZM10 14h4M12 12v5M8 20h8" />
      <path d="M8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4" />
    </>
  ),
  undo: (
    <>
      <path d="M5 8V3m0 0h5M5 3l3.3 3.3" />
      <path d="M5.5 7.5A8 8 0 1 1 4 14" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 4.5 2.7 18a2 2 0 0 0 1.75 3h15.1a2 2 0 0 0 1.75-3L13.7 4.5a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v5M12 17.5h.01" />
    </>
  ),
  x: <path d="m6 6 12 12M18 6 6 18" />,
}

export function Icon({ name, size = 24, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      focusable="false"
      height={size}
      viewBox="0 0 24 24"
      width={size}
      {...props}
    >
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
        {paths[name]}
      </g>
    </svg>
  )
}
