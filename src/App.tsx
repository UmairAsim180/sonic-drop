<<<<<<< HEAD
import { useState, useCallback } from 'react'
import Navbar from './components/Navbar'
import HeroSection from './components/HeroSection'
import AboutSection from './components/AboutSection'
import ModeSelector from './components/ModeSelector'
import SendPanel from './components/SendPanel'
import ReceivePanel from './components/ReceivePanel'
import TransmissionHistory from './components/TransmissionHistory'
import type { HistoryEntry } from './components/TransmissionHistory'
import Footer from './components/Footer'
import { useMockTransfer } from './components/mockTransfer' // TEMPORARY MOCK
import type { Mode, TransferStatus } from './components/types'

const PREVIEW_STATES: TransferStatus[] = [
  'ready',
  'listening',
  'transmitting',
  'success',
  'invalid_frame',
  'failed',
]

export default function App() {
  const [mode, setMode] = useState<Mode>('send')
  const [isDarkTheme, setIsDarkTheme] = useState(true)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const t = useMockTransfer() // TEMPORARY MOCK: swap for the real integration hook

  const addToHistory = useCallback((status: TransferStatus, message: string | null) => {
    const entry: HistoryEntry = {
      id: `${Date.now()}-${Math.random()}`,
      timestamp: new Date(),
      mode,
      status,
      message,
    }
    setHistory((prev) => [...prev, entry])
  }, [mode])

  const handleSend = useCallback((text: string) => {
    t.send(text)
    setTimeout(() => {
      addToHistory('success', text)
    }, 3000)
  }, [t, addToHistory])

  const toggleTheme = () => {
    setIsDarkTheme((v) => !v)
  }

  return (
    <div
      data-theme={isDarkTheme ? 'dark' : 'light'}
      className="flex min-h-screen w-full flex-col bg-dark-bg text-text-main"
    >
      {/* Navbar */}
      <Navbar isDark={isDarkTheme} onToggleTheme={toggleTheme} />

      {/* Hero Section */}
      <HeroSection />

      {/* Main Content — centred column, consistent horizontal gutter */}
      <main className="flex-1 py-10 sm:py-14">
        {/* Page-level container: 1152 px max, 24 px gutter mobile → 48 px desktop */}
        <div className="mx-auto w-full max-w-5xl px-6 sm:px-10 lg:px-16">

          {/* Mode Selector */}
          <div className="mb-6">
            <ModeSelector mode={mode} onModeChange={setMode} />
          </div>

          {/* Workspace Card */}
          <div className="rounded-2xl border border-border bg-card-bg p-6 shadow-2xl sm:p-10">
            {mode === 'send' ? (
              <SendPanel status={t.sendStatus} onSend={handleSend} />
            ) : (
              <ReceivePanel
                status={t.receiveStatus}
                receivedMessage={t.receivedMessage}
                errorMessage={t.errorMessage}
                onStartListening={t.startListening}
                onStopListening={t.stopListening}
              />
            )}
          </div>

          {/* Transmission History */}
          {history.length > 0 && (
            <div className="mt-6">
              <TransmissionHistory
                history={history}
                onClear={() => setHistory([])}
              />
            </div>
          )}

          {/* TEMPORARY MOCK: Preview Controls */}
          <details className="mt-6 rounded-xl border border-border bg-card-bg p-4">
            <summary className="cursor-pointer text-sm font-medium text-text-secondary">
              🛠 Preview States (mock, not real transfers)
            </summary>
            <div className="mt-3 flex flex-wrap gap-2">
              {PREVIEW_STATES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => t.preview(mode, s)}
                  className="rounded-lg border border-border bg-input-bg px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-hover hover:text-text-main transition-all duration-200"
                >
                  {s}
                </button>
              ))}
            </div>
          </details>

        </div>
      </main>

      {/* About Section */}
      <AboutSection />

      {/* Footer */}
      <Footer />
    </div>
  )
=======
/**
 * App.tsx — top-level shell
 *
 * This is a placeholder. Umair Rasheed (Frontend) will replace this with the
 * real Send/Receive UI once the integration layer is ready.
 *
 * During Phase 2 development the TransmitterDemo component below
 * provides a quick in-browser test harness for the audio transmitter.
 */
import TransmitterDemo from './audio/TransmitterDemo.tsx';

export default function App() {
  return (
    <div style={{ fontFamily: 'sans-serif', padding: '2rem', maxWidth: '640px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.5rem', marginBottom: '0.25rem' }}>🔊 SONICDROP</h1>
      <p style={{ color: '#666', marginTop: 0, marginBottom: '2rem' }}>No Wi-Fi. No Bluetooth. Just sound.</p>
      <TransmitterDemo />
    </div>
  );
>>>>>>> origin/main
}
