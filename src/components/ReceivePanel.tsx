import { useState } from 'react'
import StatusBadge from './StatusBadge'
import Waveform from './Waveform'
import { SYMBOL_DURATION_OPTIONS } from '../audio/config'
import type { TransferStatus } from '../types'
import { MicrophoneIcon, CopyIcon, StopIcon, AlertIcon, CheckIcon } from './Icons'

interface ReceivePanelProps {
  status: TransferStatus
  receivedMessage: string | null
  errorMessage: string | null
  symbolDuration: number
  onSymbolDurationChange: (duration: number) => void
  onStartListening: () => void
  onStopListening: () => void
}

export default function ReceivePanel({
  status,
  receivedMessage,
  errorMessage,
  symbolDuration,
  onSymbolDurationChange,
  onStartListening,
  onStopListening,
}: ReceivePanelProps) {
  const [copied, setCopied] = useState(false)
  const listening = status === 'listening'
  const receiving = status === 'receiving'
  const active = listening || receiving
  const hasError = status === 'failed' || status === 'error'
  const hasSuccess = status === 'success' && receivedMessage !== null

  const handleCopy = async () => {
    if (receivedMessage) {
      try {
        await navigator.clipboard.writeText(receivedMessage)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      } catch {
        // Clipboard API not available
      }
    }
  }

  return (
    <section aria-labelledby="receive-title" className="space-y-5 fade-in">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2
            id="receive-title"
            className="text-xl font-bold text-text-main"
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          >
            {listening
              ? 'Listening…'
              : receiving
                ? 'Receiving…'
                : hasSuccess
                  ? 'Message Decoded'
                  : 'Ready to Receive'}
          </h2>
          <p className="mt-0.5 text-sm text-text-secondary">
            {listening
              ? 'Listening for an incoming audio signal'
              : receiving
                ? 'Decoding the incoming message'
                : 'Listen and decode incoming messages'}
          </p>
        </div>
        <StatusBadge status={status} mode="receive" />
      </div>

      {/* Waveform */}
      <Waveform mode={status} />

      {/* Microphone status indicator */}
      {active && (
        <div className="flex items-center gap-3 rounded-xl border border-blue/20 bg-blue/5 px-4 py-3">
          <MicrophoneIcon size={20} className="shrink-0 text-blue" />
          <div>
            <p className="text-sm font-semibold text-blue">
              {receiving ? 'Message Detected' : 'Microphone Active'}
            </p>
            <p className="text-xs text-text-secondary">
              {receiving ? 'Decoding audio locally' : 'Audio is processed locally — never uploaded'}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-blue" />
            </span>
          </div>
        </div>
      )}

      {/* Control Buttons & Speed Match */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {active ? (
            <button
              type="button"
              onClick={onStopListening}
              className="
                flex items-center gap-2.5
                rounded-xl px-6 py-3 
                text-sm font-semibold text-text-main
                bg-card-bg border border-error/30
                hover:bg-error/10 hover:border-error/50 hover:text-error
                focus-visible:outline-2 focus-visible:outline-error
                active:scale-95
                transition-all duration-200
              "
            >
              <StopIcon size={16} />
              Stop Listening
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartListening}
              className="
                group flex items-center gap-2.5
                rounded-xl px-6 py-3 
                text-sm font-semibold text-white
                bg-gradient-to-r from-blue to-blue-light
                shadow-lg shadow-blue/25
                focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue
                hover:from-[#4ECEF9] hover:to-[#72DEFF]
                hover:shadow-blue/40
                hover:-translate-y-0.5
                active:translate-y-0
                transition-all duration-200
              "
            >
              <MicrophoneIcon size={18} />
              Start Listening
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="rx-speed" className="text-xs font-semibold text-text-secondary">
            Speed:
          </label>
          <select
            id="rx-speed"
            disabled={active}
            value={symbolDuration}
            onChange={(e) => onSymbolDurationChange(Number(e.target.value))}
            className="rounded-lg border border-border bg-input-bg px-3 py-2 text-xs font-medium text-text-main focus:outline-none focus:ring-2 focus:ring-blue disabled:opacity-50"
          >
            {SYMBOL_DURATION_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {Math.round(opt * 1000)} ms{' '}
                {opt === 0.04
                  ? '(Fast)'
                  : opt === 0.06
                    ? '(Balanced, Default)'
                    : '(Reliable fallback)'}
              </option>
            ))}
          </select>
          <p className="text-xs text-text-muted">
            Set the same speed on the sending device.
          </p>
        </div>
      </div>

      {/* Error Alert */}
      {hasError && (
        <div
          role="alert"
          className="rounded-xl border border-error/30 bg-error/5 p-4 fade-in"
        >
          <div className="flex items-start gap-3">
            <AlertIcon size={20} className="mt-0.5 shrink-0 text-error" />
            <div>
              <p className="font-semibold text-error">
                {status === 'error' ? 'Audio Error' : 'Transfer Failed'}
              </p>
              <p className="mt-1 text-sm text-text-secondary">
                {errorMessage ??
                  (status === 'error'
                    ? 'Check audio permissions and try again.'
                    : 'Nothing was saved. Move the devices closer, raise the sender\'s volume, and try again.')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Success: Decoded Message */}
      {hasSuccess ? (
        <div className="rounded-xl border border-success/30 bg-success/5 p-4 fade-in">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckIcon size={16} className="text-success" />
              <p className="text-xs font-semibold uppercase tracking-wide text-success">
                Integrity check passed
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                title="Copy message"
                className="
                  flex items-center gap-1.5 rounded-lg px-3 py-1.5 
                  text-xs font-medium text-text-secondary
                  bg-card-bg border border-border
                  hover:bg-hover hover:text-text-main
                  active:scale-95
                  transition-all duration-200
                "
              >
                {copied ? (
                  <>
                    <CheckIcon size={14} className="text-success" />
                    Copied!
                  </>
                ) : (
                  <>
                    <CopyIcon size={14} />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>
          <p className="break-words text-lg font-medium leading-relaxed text-text-main">
            {receivedMessage}
          </p>
        </div>
      ) : (
        !hasError && (
          <div className="rounded-xl border border-dashed border-border p-6 text-center">
            {active ? (
              <div className="space-y-2">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue/10">
                  <MicrophoneIcon size={24} className="text-blue" />
                </div>
                <p className="text-sm font-medium text-text-secondary">
                  {receiving
                    ? 'Message detected — decoding incoming audio…'
                    : 'Waiting for a message from the other device…'}
                </p>
                <p className="text-xs text-text-muted">
                  {receiving
                    ? 'Keep the devices nearby until decoding completes'
                    : 'Make sure the sender has their volume turned up'}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-card-bg">
                  <MicrophoneIcon size={24} className="text-text-muted" />
                </div>
                <p className="text-sm font-medium text-text-secondary">
                  Press Start Listening, then send a message from the other device
                </p>
                <p className="text-xs text-text-muted">
                  Decoded messages will appear here
                </p>
              </div>
            )}
          </div>
        )
      )}

      {/* Privacy note */}
      <p className="flex items-start gap-2 text-sm text-text-muted">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="mt-0.5 shrink-0 text-blue" aria-hidden>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Microphone only activates after you press Start Listening. Audio is processed on this device and is never uploaded.
      </p>
    </section>
  )
}
