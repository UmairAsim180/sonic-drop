import type { Mode, TransferStatus } from '../types'

interface StatusConfig {
  bg: string
  text: string
  dot: string
  border: string
  glow: boolean
}

const STYLES: Record<TransferStatus, StatusConfig> = {
  idle: {
    bg: 'bg-card-bg',
    text: 'text-text-secondary',
    dot: 'bg-text-secondary',
    border: 'border-border',
    glow: false,
  },
  transmitting: {
    bg: 'bg-primary/10',
    text: 'text-primary',
    dot: 'bg-primary',
    border: 'border-primary/30',
    glow: true,
  },
  listening: {
    bg: 'bg-blue/10',
    text: 'text-blue',
    dot: 'bg-blue',
    border: 'border-blue/30',
    glow: true,
  },
  receiving: {
    bg: 'bg-blue/10',
    text: 'text-blue',
    dot: 'bg-blue',
    border: 'border-blue/30',
    glow: true,
  },
  success: {
    bg: 'bg-success/10',
    text: 'text-success',
    dot: 'bg-success',
    border: 'border-success/30',
    glow: false,
  },
  failed: {
    bg: 'bg-error/10',
    text: 'text-error',
    dot: 'bg-error',
    border: 'border-error/30',
    glow: false,
  },
  error: {
    bg: 'bg-error/10',
    text: 'text-error',
    dot: 'bg-error',
    border: 'border-error/30',
    glow: false,
  },
}

function label(status: TransferStatus, mode: Mode): string {
  switch (status) {
    case 'idle':
      return 'Ready'
    case 'listening':
      return 'Listening'
    case 'receiving':
      return 'Receiving'
    case 'transmitting':
      return mode === 'send' ? 'Transmitting' : 'Processing'
    case 'success':
      return mode === 'send' ? 'Sent' : 'Message Received'
    case 'failed':
      return 'Transfer Failed'
    case 'error':
      return 'Error'
  }
}

function StatusIcon({ status }: { status: TransferStatus }) {
  if (status === 'listening' || status === 'receiving' || status === 'transmitting') {
    return (
      <span className="relative flex h-2 w-2">
        <span className={`absolute inline-flex h-full w-full rounded-full ${status === 'transmitting' ? 'bg-primary' : 'bg-blue'} opacity-75 animate-ping`} />
        <span className={`relative inline-flex h-2 w-2 rounded-full ${status === 'transmitting' ? 'bg-primary' : 'bg-blue'}`} />
      </span>
    )
  }
  
  if (status === 'success') {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M20 6L9 17L4 12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  
  if (status === 'failed' || status === 'error') {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
        <line x1="12" y1="8" x2="12" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <line x1="12" y1="16" x2="12.01" y2="16" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    )
  }
  
  return <span className="h-2 w-2 rounded-full bg-current" aria-hidden />
}

export default function StatusBadge({ status, mode }: { status: TransferStatus; mode: Mode }) {
  const styles = STYLES[status]
  
  return (
    <span
      role="status"
      className={`
        inline-flex items-center gap-2 rounded-full px-3 py-1.5 
        text-xs font-semibold tracking-wide border
        ${styles.bg} ${styles.text} ${styles.border}
        transition-all duration-300
      `}
    >
      <StatusIcon status={status} />
      <span className="uppercase">{label(status, mode)}</span>
    </span>
  )
}
