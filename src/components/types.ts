// Shared UI types. The integration layer should use these same names.

export type TransferStatus =
  | 'ready'
  | 'listening'
  | 'transmitting'
  | 'success'
  | 'invalid_frame'
  | 'failed'

export type Mode = 'send' | 'receive'

// PLACEHOLDER: the protocol owner decides the real maximum. Change it here only.
export const MAX_MESSAGE_LENGTH = 64

export interface SendPanelProps {
  status: TransferStatus
  onSend: (text: string) => void
}

export interface ReceivePanelProps {
  status: TransferStatus
  receivedMessage: string | null
  errorMessage: string | null
  onStartListening: () => void
  onStopListening: () => void
}
