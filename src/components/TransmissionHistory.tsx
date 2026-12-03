import type { Mode, TransferStatus } from '../types'

export interface HistoryEntry {
  id: string
  timestamp: Date
  mode: Mode
  status: TransferStatus
  message: string | null
}

interface TransmissionHistoryProps {
  history: HistoryEntry[]
  onClear: () => void
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function StatusDot({ status }: { status: TransferStatus }) {
  const colors: Record<TransferStatus, string> = {
    idle: 'bg-text-secondary',
    listening: 'bg-blue',
    receiving: 'bg-blue',
    transmitting: 'bg-primary',
    success: 'bg-success',
    failed: 'bg-error',
    error: 'bg-error',
  }
  return <span className={`inline-block h-2 w-2 rounded-full ${colors[status]}`} aria-hidden />
}

export default function TransmissionHistory({ history, onClear }: TransmissionHistoryProps) {
  if (history.length === 0) return null

  return (
    <section
      aria-labelledby="history-heading"
      className="rounded-2xl border border-border bg-card-bg p-5 sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3
          id="history-heading"
          className="text-sm font-semibold uppercase tracking-wide text-text-secondary"
        >
          Transmission History
        </h3>
        <button
          type="button"
          onClick={onClear}
          className="
            rounded-lg px-3 py-1 
            text-xs font-medium text-text-muted
            hover:bg-border hover:text-text-secondary
            transition-all duration-200
          "
        >
          Clear
        </button>
      </div>

      <ol
        className="space-y-2"
        aria-label="Recent transmissions"
      >
        {history.slice().reverse().map((entry) => (
          <li
            key={entry.id}
            className="flex items-start gap-3 rounded-xl border border-border bg-input-bg p-3 text-sm"
          >
            {/* Mode icon */}
            <div className="mt-0.5 shrink-0">
              {entry.mode === 'send' ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="text-primary" aria-hidden>
                  <path d="M22 2L11 13M22 2L15 22L11 13M22 2L2 9L11 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="text-blue" aria-hidden>
                  <path d="M12 1C10.34 1 9 2.34 9 4V12C9 13.66 10.34 15 12 15C13.66 15 15 13.66 15 12V4C15 2.34 13.66 1 12 1Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M19 10V12C19 15.87 15.87 19 12 19C8.13 19 5 15.87 5 12V10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </div>

            {/* Content */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <StatusDot status={entry.status} />
                <span className="font-medium capitalize text-text-main">
                  {entry.mode === 'send' ? 'Sent' : 'Received'}
                </span>
                {entry.message && (
                  <span className="truncate text-text-secondary">
                    — "{entry.message}"
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-text-muted">
                {formatTime(entry.timestamp)}
              </p>
            </div>

            {/* Status text */}
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                entry.status === 'success'
                  ? 'bg-success/10 text-success'
                  : entry.status === 'failed' || entry.status === 'error'
                  ? 'bg-error/10 text-error'
                  : 'bg-text-secondary/10 text-text-secondary'
              }`}
            >
              {entry.status.replace('_', ' ')}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
