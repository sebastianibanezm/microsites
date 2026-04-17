import type { Config } from 'tailwindcss'

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        neon: '#00D4FF',
        'samsara-orange': '#FF6600',
        dark: '#0D1117',
        navy: '#1A2332',
        'card-bg': '#1E2A3A',
        'panel-bg': '#151C28',
        border: '#2A3A4A',
        muted: '#8899AA',
      },
    },
  },
  plugins: [],
} satisfies Config
