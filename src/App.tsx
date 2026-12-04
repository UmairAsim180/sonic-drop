import { useState, useCallback } from 'react'
import Navbar from './components/Navbar'
import HeroSection from './components/HeroSection'
import AboutSection from './components/AboutSection'
import ModeSelector from './components/ModeSelector'
import SendPanel from './components/SendPanel'
import ReceivePanel from './components/ReceivePanel'
import TransmissionHistory from './components/TransmissionHistory'
import Footer from './components/Footer'
import TransmitterDemo from './audio/TransmitterDemo.tsx'
import { useTransferController } from './integration/useTransferController'
import type { Mode } from './types'

export default function App() {
  const [mode, setMode] = useState<Mode>('send')
  const [isDarkTheme, setIsDarkTheme] = useState(true)
  const t = useTransferController()

  const handleModeChange = useCallback(
    (nextMode: Mode) => {
      if (nextMode !== mode && nextMode === 'send') {
        t.stopListening()
      }
      setMode(nextMode)
    },
    [mode, t],
  )

  const handleSend = useCallback(
    (text: string) => {
      void t.send(text)
    },
    [t],
  )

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
            <ModeSelector mode={mode} onModeChange={handleModeChange} />
          </div>

          {/* Workspace Card */}
          <div className="rounded-2xl border border-border bg-card-bg p-6 shadow-2xl sm:p-10">
            {mode === 'send' ? (
              <SendPanel
                status={t.sendStatus}
                errorMessage={t.sendError}
                volume={t.volume}
                onVolumeChange={t.setVolume}
                symbolDuration={t.symbolDuration}
                onSymbolDurationChange={t.setSymbolDuration}
                onSend={handleSend}
              />
            ) : (
              <ReceivePanel
                status={t.receiveStatus}
                receivedMessage={t.receivedMessage}
                errorMessage={t.errorMessage}
                symbolDuration={t.symbolDuration}
                onSymbolDurationChange={t.setSymbolDuration}
                onStartListening={() => {
                  void t.startListening()
                }}
                onStopListening={t.stopListening}
              />
            )}
          </div>

          {/* Transmission History */}
          {t.history.length > 0 && (
            <div className="mt-6">
              <TransmissionHistory
                history={t.history}
                onClear={t.clearHistory}
              />
            </div>
          )}

          <details className="mt-4 rounded-xl border border-border bg-card-bg p-4">
            <summary className="cursor-pointer text-sm font-medium text-text-secondary">
              Audio transmitter test harness
            </summary>
            <div className="mt-4">
              <TransmitterDemo />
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
}
