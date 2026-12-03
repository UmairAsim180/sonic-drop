import type { TransferStatus } from '../types'

const BARS = Array.from({ length: 32 }, (_, i) => i)

// Decorative animated waveform that reflects app state
export default function Waveform({ mode }: { mode: TransferStatus }) {
  const transmitting = mode === 'transmitting'
  const listening = mode === 'listening' || mode === 'receiving'
  const active = transmitting || listening

  // Purple gradient for transmitting, blue gradient for listening, subtle gray for idle
  const getBarColor = (index: number) => {
    if (transmitting) {
      return index % 2 === 0 ? 'bg-primary' : 'bg-primary-light'
    } else if (listening) {
      return index % 2 === 0 ? 'bg-blue' : 'bg-blue-light'
    }
    return 'bg-border'
  }

  const getBarHeight = (index: number) => {
    // Create a wave pattern with varying heights
    const pattern = [0.3, 0.6, 0.9, 1.0, 0.8, 0.5, 0.4, 0.7, 0.95, 0.75, 0.5, 0.3]
    return pattern[index % pattern.length]
  }

  return (
    <div 
      aria-hidden 
      className="relative flex h-24 items-center justify-center gap-1 rounded-xl bg-gradient-to-br from-card-bg to-input-bg p-4 overflow-hidden"
    >
      {/* Background glow effect */}
      {active && (
        <div
          className={`absolute inset-0 opacity-20 blur-2xl ${
            transmitting
              ? 'bg-gradient-to-r from-primary to-primary-light' 
              : 'bg-gradient-to-r from-blue to-blue-light'
          }`}
        />
      )}
      
      {/* Waveform bars */}
      <div className="relative z-10 flex h-full items-center gap-1 w-full justify-center">
        {BARS.map((i) => {
          const baseHeight = getBarHeight(i)
          return (
            <div
              key={i}
              className={`flex-1 max-w-[8px] rounded-full transition-all duration-300 ${getBarColor(i)} ${
                !active ? 'bar-idle' : 'bar-run'
              }`}
              style={
                !active
                  ? { 
                      height: `${baseHeight * 30}%`,
                      opacity: 0.4,
                      animationDelay: `${(i % 8) * -0.3}s`,
                    }
                  : {
                      height: `${baseHeight * 100}%`,
                      // Transmitting alternates speeds to echo FSK tones
                      animationDuration:
                        transmitting
                          ? `${0.4 + (i % 2) * 0.3}s` 
                          : `${0.8 + (i % 5) * 0.25}s`,
                      animationDelay: `${(i % 10) * -0.12}s`,
                    }
              }
            />
          )
        })}
      </div>

      {/* Status indicator dot */}
      {active && (
        <div className="absolute top-3 right-3 flex items-center gap-2">
          <div
            className={`h-2 w-2 rounded-full ${
              transmitting ? 'bg-primary' : 'bg-blue'
            } glow-active`}
          />
          <span className="text-xs font-medium text-text-secondary">
            {transmitting ? 'Transmitting' : mode === 'receiving' ? 'Receiving' : 'Listening'}
          </span>
        </div>
      )}
    </div>
  )
}
