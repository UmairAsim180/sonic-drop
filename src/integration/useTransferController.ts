/**
 * useTransferController.ts — SONICDROP Integration Layer
 *
 * Coordinates UI ↔ protocol ↔ audio layers:
 *   Send:    text → encodeText → buildFrame → transmitBits
 *   Receive: AcousticReceiver → onBitsReady → parseFrame → decodeText
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEBUG_AUDIO,
  DEFAULT_TX_VOLUME,
  FFT_SIZE,
  FSK_FREQ_0,
  FSK_FREQ_1,
  MAX_MESSAGE_CHARS,
  MAX_PAYLOAD_BYTES,
  MAX_TX_VOLUME,
  MIN_TX_VOLUME,
  SYMBOL_DURATION,
} from '../audio/config.ts';
import { AcousticReceiver } from '../audio/receiver.ts';
import { stopTransmission, transmitBits } from '../audio/transmitter.ts';
import type { HistoryEntry } from '../components/TransmissionHistory.tsx';
import { buildFrame, decodeText, encodeText, parseFrame } from '../protocol/frame.ts';
import type { Mode, ParseResult, TransferStatus } from '../types.ts';

export function formatParseError(
  reason: Extract<ParseResult, { ok: false }>['reason'],
): string {
  switch (reason) {
    case 'crc-mismatch':
      return 'Integrity check failed (CRC mismatch). Move devices closer and try again.';
    case 'incomplete':
      return 'Incomplete frame received before timeout. Keep devices steady and retry.';
    case 'bad-length':
      return 'Invalid frame length received.';
    case 'no-sync':
      return 'Signal detected, but frame sync marker was not found.';
  }
}

function formatAudioError(err: Error): string {
  const msg = err.message || 'Audio error occurred.';
  if (/NotAllowedError|Permission denied|PermissionDismissed/i.test(msg)) {
    return 'Microphone permission was denied. Allow microphone access in your browser settings and try again.';
  }
  if (/NotFoundError|Requested device not found/i.test(msg)) {
    return 'No microphone was found on this device.';
  }
  return msg;
}

export function useTransferController() {
  const [sendStatus, setSendStatus] = useState<TransferStatus>('idle');
  const [sendError, setSendError] = useState<string | null>(null);
  const [receiveStatus, setReceiveStatus] = useState<TransferStatus>('idle');
  const [receivedMessage, setReceivedMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [volume, setVolumeState] = useState<number>(DEFAULT_TX_VOLUME);
  const [symbolDuration, setSymbolDuration] = useState<number>(SYMBOL_DURATION);

  const setVolume = useCallback((next: number) => {
    if (!Number.isFinite(next)) return;
    setVolumeState(Math.min(MAX_TX_VOLUME, Math.max(MIN_TX_VOLUME, next)));
  }, []);

  const receiverRef = useRef<AcousticReceiver | null>(null);
  const transmittingRef = useRef(false);
  const mountedRef = useRef(true);

  const appendHistory = useCallback(
    (mode: Mode, status: TransferStatus, message: string | null) => {
      setHistory((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: new Date(),
          mode,
          status,
          message,
        },
      ]);
    },
    [],
  );

  const stopListening = useCallback(() => {
    if (receiverRef.current) {
      receiverRef.current.stop();
      receiverRef.current = null;
    }
    if (mountedRef.current) {
      setReceiveStatus((prev) =>
        prev === 'listening' || prev === 'receiving' ? 'idle' : prev,
      );
    }
  }, []);

  const send = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) {
        setSendError('Please enter a message before sending.');
        setSendStatus('error');
        return;
      }
      if (text.length > MAX_MESSAGE_CHARS) {
        setSendError(`Message exceeds ${MAX_MESSAGE_CHARS} characters.`);
        setSendStatus('error');
        return;
      }
      if (transmittingRef.current) {
        return;
      }

      const payload = encodeText(text);
      if (payload.length > MAX_PAYLOAD_BYTES) {
        setSendError(
          `Message UTF-8 byte length (${payload.length}) exceeds ${MAX_PAYLOAD_BYTES} bytes.`,
        );
        setSendStatus('error');
        return;
      }

      // Release microphone if currently listening before transmitting
      if (receiverRef.current) {
        receiverRef.current.stop();
        receiverRef.current = null;
        setReceiveStatus('idle');
      }

      transmittingRef.current = true;
      setSendError(null);
      setSendStatus('transmitting');

      try {
        const frameBits = buildFrame(payload);
        await transmitBits(frameBits, {
          freq0: FSK_FREQ_0,
          freq1: FSK_FREQ_1,
          symbolDuration,
          volume,
        });

        if (!mountedRef.current) return;
        setSendStatus('success');
        appendHistory('send', 'success', text);
      } catch (err) {
        if (!mountedRef.current) return;
        const message =
          err instanceof Error ? err.message : 'Audio transmission failed.';
        if (/stopped/i.test(message)) {
          setSendStatus('idle');
          return;
        }
        setSendError(message);
        setSendStatus('error');
        appendHistory('send', 'error', text);
      } finally {
        transmittingRef.current = false;
      }
    },
    [appendHistory, symbolDuration, volume],
  );

  const startListening = useCallback(async () => {
    if (transmittingRef.current) {
      stopTransmission();
    }

    if (receiverRef.current) {
      receiverRef.current.stop();
      receiverRef.current = null;
    }

    setReceivedMessage(null);
    setErrorMessage(null);
    setReceiveStatus('listening');

    const receiver = new AcousticReceiver({
      freq0: FSK_FREQ_0,
      freq1: FSK_FREQ_1,
      symbolDuration,
      fftSize: FFT_SIZE,
      onPreamble: () => {
        if (!mountedRef.current || receiverRef.current !== receiver) return;
        setReceiveStatus('receiving');
      },
      onBitsReady: (bits: Uint8Array) => {
        receiver.stop();
        if (receiverRef.current === receiver) {
          receiverRef.current = null;
        }
        if (!mountedRef.current) return;

        const parsed = parseFrame(bits);
        if (DEBUG_AUDIO) {
          console.info(
            `[SONICDROP RX] Frame bits=${bits.length} | parse=${parsed.ok ? `OK (${parsed.payload.length}B payload, CRC valid)` : `FAIL (${parsed.reason})`}`,
          );
        }
        if (!parsed.ok) {
          setReceivedMessage(null);
          setErrorMessage(formatParseError(parsed.reason));
          setReceiveStatus('failed');
          appendHistory('receive', 'failed', null);
          return;
        }

        try {
          const decoded = decodeText(parsed.payload);
          setReceivedMessage(decoded);
          setErrorMessage(null);
          setReceiveStatus('success');
          appendHistory('receive', 'success', decoded);
        } catch {
          setReceivedMessage(null);
          setErrorMessage('Received payload contains invalid UTF-8 bytes.');
          setReceiveStatus('failed');
          appendHistory('receive', 'failed', null);
        }
      },
      onError: (err: Error) => {
        receiver.stop();
        if (receiverRef.current === receiver) {
          receiverRef.current = null;
        }
        if (!mountedRef.current) return;
        setErrorMessage(formatAudioError(err));
        setReceiveStatus('error');
      },
    });

    receiverRef.current = receiver;

    try {
      await receiver.start();
    } catch {
      // AcousticReceiver.start() already invokes onError and cleans up.
    }
  }, [appendHistory, symbolDuration]);

  const clearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (receiverRef.current) {
        receiverRef.current.stop();
        receiverRef.current = null;
      }
      stopTransmission();
    };
  }, []);

  return {
    sendStatus,
    sendError,
    receiveStatus,
    receivedMessage,
    errorMessage,
    history,
    volume,
    setVolume,
    symbolDuration,
    setSymbolDuration,
    send,
    startListening,
    stopListening,
    clearHistory,
  };
}
