// TEMPORARY MOCK — delete this file during integration.
// Replace useMockTransfer() in App.tsx with the real hook from src/integration/.
// It only drives the UI so every state can be previewed. It does not use sound.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Mode, TransferStatus } from './types'

export function useMockTransfer() {
  const [sendStatus, setSendStatus] = useState<TransferStatus>('ready')
  const [receiveStatus, setReceiveStatus] = useState<TransferStatus>('ready')
  const [receivedMessage, setReceivedMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const clear = () => window.clearTimeout(timer.current)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const send = useCallback((_text: string) => {
    clear()
    setSendStatus('transmitting')
    timer.current = window.setTimeout(() => setSendStatus('success'), 3000)
  }, [])

  const startListening = useCallback(() => {
    clear()
    setReceivedMessage(null)
    setErrorMessage(null)
    setReceiveStatus('listening')
  }, [])

  const stopListening = useCallback(() => {
    clear()
    setReceiveStatus('ready')
  }, [])

  // Preview helper: force a state so each screen can be checked.
  const preview = useCallback((mode: Mode, status: TransferStatus) => {
    clear()
    if (mode === 'send') {
      setSendStatus(status)
      return
    }
    setReceiveStatus(status)
    setReceivedMessage(status === 'success' ? 'Sample message (preview only)' : null)
    setErrorMessage(null)
  }, [])

  return {
    sendStatus,
    receiveStatus,
    receivedMessage,
    errorMessage,
    send,
    startListening,
    stopListening,
    preview,
  }
}
