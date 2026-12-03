const HERO_BARS = Array.from({ length: 24 }, (_, i) => i)

function HeroWaveform() {
  const heights = [0.3, 0.6, 0.85, 1.0, 0.75, 0.5, 0.65, 0.9, 0.7, 0.4, 0.55, 0.8]
  return (
    <div aria-hidden className="flex h-16 items-center justify-center gap-1">
      {HERO_BARS.map((i) => {
        const h = heights[i % heights.length]
        const isPurple = i % 3 !== 2
        return (
          <div
            key={i}
            className={`w-1.5 rounded-full bar-run ${isPurple ? 'bg-primary' : 'bg-blue'}`}
            style={{
              height: `${h * 100}%`,
              opacity: 0.5 + h * 0.5,
              animationDuration: `${0.6 + (i % 4) * 0.3}s`,
              animationDelay: `${(i % 8) * -0.15}s`,
            }}
          />
        )
      })}
    </div>
  )
}

export default function HeroSection() {
  return (
    <section
      id="hero"
      className="relative w-full overflow-hidden py-16 text-center sm:py-24"
      aria-labelledby="hero-heading"
    >
      {/* Background gradient blobs — decorative only */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-32 top-0 h-72 w-72 rounded-full bg-primary opacity-10 blur-3xl" />
        <div className="absolute -right-32 top-10 h-72 w-72 rounded-full bg-blue opacity-10 blur-3xl" />
        <div className="absolute left-1/2 top-1/2 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary opacity-5 blur-3xl" />
      </div>

      {/*
        Inner container:
          - mx-auto + max-w-2xl keeps text comfortably readable at any viewport
          - px-6 sm:px-10 matches the main content gutter so nothing feels misaligned
          - text-center is here (not on <section>) so it only targets this block
      */}
      <div className="relative z-10 mx-auto w-full max-w-2xl px-6 text-center sm:px-10">

        {/* Pill badge */}
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 text-sm font-medium text-text-secondary">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
          </span>
          Acoustic data transfer — no internet required
        </div>

        {/* Animated Waveform */}
        <div className="mb-8">
          <HeroWaveform />
        </div>

        {/* Main heading */}
        <h1
          id="hero-heading"
          className="text-4xl font-extrabold leading-tight sm:text-5xl lg:text-6xl"
          style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
        >
          Share Messages{' '}
          <span
            style={{
              background: 'linear-gradient(135deg, #7958E8 0%, #38BDF8 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
            }}
          >
            Through Sound.
          </span>
        </h1>

        {/* Subtitle */}
        <p className="mt-5 text-lg font-medium text-text-secondary sm:text-xl">
          No Wi-Fi. No Bluetooth. Just sound.
        </p>

        <p className="mt-3 text-sm leading-relaxed text-text-muted">
          SONICDROP encodes messages into audio tones and decodes them on the receiving device —
          entirely offline, entirely local.
        </p>
      </div>
    </section>
  )
}
