import { useState } from 'react'
import StatusBadge from './StatusBadge'
import Waveform from './Waveform'
import { MAX_MESSAGE_CHARS } from '../audio/config'
import type { TransferStatus } from '../types'
import { SendIcon, TrashIcon } from './Icons'

interface SendPanelProps {
  status: TransferStatus
  onSend: (text: string) => void
}

export default function SendPanel({ status, onSend }: SendPanelProps) {
  const [text, setText] = useState('')
  const [isFocused, setIsFocused] = useState(false)
  const busy = status === 'transmitting'
  const canSend = text.trim().length > 0 && !busy
  const charPercentage = (text.length / MAX_MESSAGE_CHARS) * 100
  const isNearLimit = charPercentage > 80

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

      {/* Tip text */}
      <p className="flex items-start gap-2 text-sm text-text-muted">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="mt-0.5 shrink-0 text-blue" aria-hidden>
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
          <line x1="12" y1="8" x2="12" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <line x1="12" y1="16" x2="12.01" y2="16" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        Position the receiving device nearby, turn your volume up, and keep the room quiet for best results.
      </p>
    </section>
  )
}
