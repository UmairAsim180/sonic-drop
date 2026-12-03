import type { Mode } from '../types'
import { SendIcon, MicrophoneIcon } from './Icons'

interface ModeSelectorProps {
  mode: Mode
  onModeChange: (mode: Mode) => void
}

export default function ModeSelector({ mode, onModeChange }: ModeSelectorProps) {
  const modes: Array<{
    value: Mode
    icon: React.ComponentType<{ size?: number; className?: string }>
    title: string
    description: string
  }> = [
    {
      value: 'send',
      icon: SendIcon,
      title: 'Send a Message',
      description: 'Transmit your message through sound',
    },
    {
      value: 'receive',
      icon: MicrophoneIcon,
      title: 'Receive a Message',
      description: 'Listen and decode incoming messages',
    },
  ]

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {modes.map((m) => {
        const Icon = m.icon
        const isActive = mode === m.value
        return (
          <button
            key={m.value}
            type="button"
            onClick={() => onModeChange(m.value)}
            role="tab"
            aria-selected={isActive}
            className={`
              group relative overflow-hidden rounded-2xl border-2 p-5 text-left
              transition-all duration-300
              focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary
              ${
                isActive
                  ? 'border-primary bg-gradient-to-br from-primary/10 to-blue/10 shadow-lg shadow-primary/20'
                  : 'border-border bg-card-bg hover:border-primary/50 hover:bg-hover'
              }
            `}
          >
            {/* Background glow (only when active) */}
            {isActive && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary/5 to-blue/5"
              />
            )}

            <div className="relative z-10 flex items-start gap-4">
              {/* Icon */}
              <div
                className={`
                  flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-all duration-300
                  ${
                    isActive
                      ? 'bg-gradient-to-br from-primary to-primary-light text-white shadow-lg shadow-primary/30'
                      : 'bg-border text-text-muted group-hover:bg-border-hover group-hover:text-text-secondary'
                  }
                `}
              >
                <Icon size={24} />
              </div>

              {/* Text */}
              <div className="flex-1">
                <h3
                  className={`
                    text-base font-bold transition-colors duration-300
                    ${isActive ? 'text-text-main' : 'text-text-secondary group-hover:text-text-main'}
                  `}
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                >
                  {m.title}
                </h3>
                <p
                  className={`
                    mt-1 text-sm transition-colors duration-300
                    ${isActive ? 'text-text-secondary' : 'text-text-muted group-hover:text-text-secondary'}
                  `}
                >
                  {m.description}
                </p>
              </div>

              {/* Active indicator */}
              {isActive && (
                <div className="absolute right-4 top-4">
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                      <path
                        d="M20 6L9 17L4 12"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                </div>
              )}
            </div>
          </button>
        )
      })}
    </div>
  )
}
