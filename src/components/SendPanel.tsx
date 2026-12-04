import { useState } from 'react'
import StatusBadge from './StatusBadge'
import Waveform from './Waveform'
import {
  MAX_MESSAGE_CHARS,
  MAX_TX_VOLUME,
  MIN_TX_VOLUME,
  PREAMBLE_BIT_COUNT,
  SYMBOL_DURATION_OPTIONS,
} from '../audio/config'
import { getTransmitDuration } from '../audio/transmitter'
import { encodeText } from '../protocol/frame'
import type { TransferStatus } from '../types'
import { SendIcon, TrashIcon, AlertIcon, CheckIcon } from './Icons'

interface SendPanelProps {
  status: TransferStatus
  errorMessage?: string | null
  volume: number
  onVolumeChange: (volume: number) => void
  symbolDuration: number
  onSymbolDurationChange: (duration: number) => void
  onSend: (text: string) => void
}

export default function SendPanel({
  status,
  errorMessage,
  volume,
  onVolumeChange,
  symbolDuration,
  onSymbolDurationChange,
  onSend,
}: SendPanelProps) {
  const [text, setText] = useState('')
  const [isFocused, setIsFocused] = useState(false)
  const busy = status === 'transmitting'
  const canSend = text.trim().length > 0 && !busy
  const charPercentage = (text.length / MAX_MESSAGE_CHARS) * 100
  const isNearLimit = charPercentage > 80
  const trimmedText = text.trim()
  const estimatedBits =
    trimmedText.length > 0 ? PREAMBLE_BIT_COUNT + 48 + encodeText(trimmedText).length * 8 : 0
  const estimatedSeconds =
    estimatedBits > 0 ? getTransmitDuration(estimatedBits, symbolDuration) : 0

  const handleSend = () => {
    if (canSend) {
      onSend(text.trim())
    }
  }

  const handleClear = () => {
    setText('')
  }

  return (
    <section aria-labelledby="send-title" className="space-y-5 fade-in">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2
            id="send-title"
            className="text-xl font-bold text-text-main"
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          >
            Create Your Message
          </h2>
          <p className="mt-0.5 text-sm text-text-secondary">
            Transmit a message through sound waves
          </p>
        </div>
        <StatusBadge status={status} mode="send" />
      </div>

      {/* Waveform */}
      <Waveform mode={busy ? 'transmitting' : 'idle'} />

      {/* Message Input */}
      <div className="space-y-2">
        <label
          htmlFor="message"
          className="block text-sm font-semibold text-text-main"
        >
          Your message
        </label>

        <div
          className={`relative rounded-xl transition-all duration-300 ${
            isFocused
              ? 'ring-2 ring-primary ring-offset-1 ring-offset-card-bg'
              : 'ring-1 ring-border'
          }`}
        >
          <textarea
            id="message"
            value={text}
            maxLength={MAX_MESSAGE_CHARS}
            rows={4}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            placeholder="Type your message here..."
            className="
              w-full resize-none rounded-xl 
              bg-input-bg text-text-main 
              p-4 text-base leading-relaxed
              placeholder:text-text-muted
              focus:outline-none
              disabled:opacity-50 disabled:cursor-not-allowed
              transition-all duration-300
            "
          />

          {/* Char count inside textarea bottom-right */}
          <div className="absolute bottom-3 right-3 flex items-center gap-2">
            <span
              className={`text-xs font-medium tabular-nums ${
                isNearLimit
                  ? text.length >= MAX_MESSAGE_CHARS
                    ? 'text-error'
                    : 'text-warning'
                  : 'text-text-muted'
              }`}
            >
              {text.length}/{MAX_MESSAGE_CHARS}
            </span>
          </div>
        </div>

        {/* Progress bar for character count */}
        <div className="h-1 w-full overflow-hidden rounded-full bg-border">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              text.length >= MAX_MESSAGE_CHARS
                ? 'bg-error'
                : isNearLimit
                ? 'bg-warning'
                : 'bg-primary'
            }`}
            style={{ width: `${Math.min(charPercentage, 100)}%` }}
          />
        </div>
      </div>

      {/* Audio & Speed Controls */}
      <div className="grid gap-4 rounded-xl border border-border bg-input-bg p-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-text-secondary">
            <label htmlFor="tx-volume">Tone Volume</label>
            <span className="tabular-nums text-text-main">{Math.round(volume * 100)}%</span>
          </div>
          <input
            id="tx-volume"
            type="range"
            min={MIN_TX_VOLUME}
            max={MAX_TX_VOLUME}
            step={0.05}
            disabled={busy}
            value={volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="w-full accent-primary disabled:opacity-50"
          />
          <p className="text-xs text-text-muted">Starts at 15%; app output is capped at 75%.</p>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-text-secondary">
            <label htmlFor="tx-speed">Symbol Speed</label>
            {estimatedSeconds > 0 && (
              <span className="tabular-nums text-text-muted">~{estimatedSeconds.toFixed(1)}s</span>
            )}
          </div>
          <select
            id="tx-speed"
            disabled={busy}
            value={symbolDuration}
            onChange={(e) => onSymbolDurationChange(Number(e.target.value))}
            className="w-full rounded-lg border border-border bg-card-bg px-3 py-1.5 text-xs font-medium text-text-main focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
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
            Set the same speed on the receiving device.
          </p>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!canSend}
          onClick={handleSend}
          className="
            group flex items-center gap-2.5
            rounded-xl px-6 py-3 
            text-sm font-semibold text-white
            bg-gradient-to-r from-primary to-primary-light
            shadow-lg shadow-primary/25
            focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary
            enabled:hover:from-[#8A6CF0] enabled:hover:to-[#AB91FF]
            enabled:hover:shadow-primary/40
            enabled:hover:-translate-y-0.5
            enabled:active:translate-y-0
            disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none
            transition-all duration-200
          "
        >
          <SendIcon
            size={18}
            className="transition-transform duration-200 group-enabled:group-hover:translate-x-0.5"
          />
          {busy ? 'Transmitting…' : 'Send Message'}
        </button>

        {text.length > 0 && !busy && (
          <button
            type="button"
            onClick={handleClear}
            title="Clear message"
            className="
              flex items-center gap-2 
              rounded-xl px-4 py-3 
              text-sm font-medium text-text-secondary
              bg-card-bg border border-border
              hover:bg-hover hover:text-text-main hover:border-border-hover
              focus-visible:outline-2 focus-visible:outline-primary
              active:scale-95
              transition-all duration-200
            "
          >
            <TrashIcon size={16} />
            Clear
          </button>
        )}
      </div>

      {/* Status Feedback */}
      {(status === 'error' || status === 'failed') && (
        <div
          role="alert"
          className="rounded-xl border border-error/30 bg-error/5 p-4 fade-in"
        >
          <div className="flex items-start gap-3">
            <AlertIcon size={20} className="mt-0.5 shrink-0 text-error" />
            <div>
              <p className="font-semibold text-error">Transmission Error</p>
              <p className="mt-1 text-sm text-text-secondary">
                {errorMessage ?? 'Could not transmit audio. Check speaker permissions and try again.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {status === 'success' && (
        <div
          role="status"
          className="rounded-xl border border-success/30 bg-success/5 p-4 fade-in"
        >
          <div className="flex items-center gap-2.5">
            <CheckIcon size={18} className="shrink-0 text-success" />
            <p className="text-sm font-medium text-success">
              Message transmitted successfully.
            </p>
          </div>
        </div>
      )}

      {/* Tip text */}
      <p className="flex items-start gap-2 text-sm text-text-muted">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="mt-0.5 shrink-0 text-blue" aria-hidden>
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
          <line x1="12" y1="8" x2="12" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <line x1="12" y1="16" x2="12.01" y2="16" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        Start at 15% Tone Volume and adjust gradually. Keep devices nearby, and avoid speaker or system volume levels that sound distorted.
      </p>
    </section>
  )
}
