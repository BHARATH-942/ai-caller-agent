/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'], mono: ['JetBrains Mono', 'ui-monospace', 'monospace'] },
      colors: {
        background: 'hsl(var(--background))', foreground: 'hsl(var(--foreground))',
        card: 'hsl(var(--card))', muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        border: 'hsl(var(--border))', input: 'hsl(var(--input))', ring: 'hsl(var(--ring))',
        primary: { DEFAULT: 'hsl(var(--primary))', foreground: 'hsl(var(--primary-foreground))', soft: 'hsl(var(--primary-soft))' },
        destructive: { DEFAULT: 'hsl(var(--destructive))', foreground: '0 0% 100%' },
        success: 'hsl(var(--success))', warning: 'hsl(var(--warning))',
        navy: { 950: '#0a0f24', 900: '#0f1630', 800: '#161f42', 700: '#1f2a55' },
      },
      borderRadius: { lg: '0.875rem', xl: '1.125rem', '2xl': '1.5rem' },
      boxShadow: { card: '0 1px 2px rgb(15 22 48 / 0.04), 0 4px 16px -4px rgb(15 22 48 / 0.08)', pop: '0 12px 40px -8px rgb(79 70 229 / 0.35)' },
      keyframes: { 'fade-up': { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } }, pulse2: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.45 } } },
      animation: { 'fade-up': 'fade-up .35s ease both', pulse2: 'pulse2 1.6s ease-in-out infinite' },
    },
  },
  plugins: [],
};
