import { useState } from 'react'
import { WaveformLogoIcon, MoonIcon, SunIcon } from './Icons'

interface NavbarProps {
  isDark: boolean
  onToggleTheme: () => void
}

export default function Navbar({ isDark, onToggleTheme }: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <nav
      className="sticky top-0 z-50 w-full border-b border-border/50 bg-dark-bg/80 backdrop-blur-md"
      aria-label="Main navigation"
    >
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-4 sm:px-10 lg:px-16">
        {/* Logo */}
        <a
          href="#"
          className="flex items-center gap-2.5 text-text-main no-underline transition-opacity hover:opacity-80"
          aria-label="SONICDROP home"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary-light shadow-lg shadow-primary/30">
            <WaveformLogoIcon size={22} className="text-white" />
          </div>
          <span
            className="text-lg font-extrabold tracking-tight"
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          >
            SONIC<span className="text-primary">DROP</span>
          </span>
        </a>

        {/* Desktop Nav Links */}
        <div className="hidden items-center gap-6 sm:flex">
          <a
            href="#hero"
            className="text-sm font-medium text-text-secondary transition-colors duration-200 hover:text-text-main"
          >
            Home
          </a>
          <a
            href="#about"
            className="text-sm font-medium text-text-secondary transition-colors duration-200 hover:text-text-main"
          >
            About
          </a>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="
              flex h-9 w-9 items-center justify-center rounded-xl
              border border-border bg-card-bg
              text-text-secondary
              hover:border-primary/50 hover:bg-hover hover:text-text-main
              focus-visible:outline-2 focus-visible:outline-primary
              active:scale-95
              transition-all duration-200
            "
            aria-pressed={!isDark}
          >
            {isDark ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>
        </div>

        {/* Mobile: Theme toggle + hamburger */}
        <div className="flex items-center gap-3 sm:hidden">
          <button
            type="button"
            onClick={onToggleTheme}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="
              flex h-9 w-9 items-center justify-center rounded-xl
              border border-border bg-card-bg
              text-text-secondary
              hover:bg-hover hover:text-text-main
              transition-all duration-200
            "
          >
            {isDark ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className="
              flex h-9 w-9 flex-col items-center justify-center gap-1.5 rounded-xl
              border border-border bg-card-bg
              text-text-secondary
              hover:bg-hover hover:text-text-main
              transition-all duration-200
            "
          >
            <span
              className={`h-0.5 w-5 rounded-full bg-current transition-all duration-300 ${menuOpen ? 'translate-y-2 rotate-45' : ''}`}
            />
            <span
              className={`h-0.5 w-5 rounded-full bg-current transition-all duration-300 ${menuOpen ? 'opacity-0' : ''}`}
            />
            <span
              className={`h-0.5 w-5 rounded-full bg-current transition-all duration-300 ${menuOpen ? '-translate-y-2 -rotate-45' : ''}`}
            />
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {menuOpen && (
        <div
          id="mobile-menu"
          className="border-t border-border bg-dark-bg px-4 pb-4 sm:hidden slide-in"
        >
          <div className="flex flex-col gap-1 pt-3">
            <a
              href="#hero"
              onClick={() => setMenuOpen(false)}
              className="rounded-lg px-3 py-2.5 text-sm font-medium text-text-secondary hover:bg-card-bg hover:text-text-main transition-all duration-200"
            >
              Home
            </a>
            <a
              href="#about"
              onClick={() => setMenuOpen(false)}
              className="rounded-lg px-3 py-2.5 text-sm font-medium text-text-secondary hover:bg-card-bg hover:text-text-main transition-all duration-200"
            >
              About
            </a>
          </div>
        </div>
      )}
    </nav>
  )
}
