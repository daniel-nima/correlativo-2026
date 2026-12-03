import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        inter: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Palette Stitch / UNI Azul institucional
        primary: '#001e40',
        'primary-container': '#003366',
        'on-primary': '#ffffff',
        'on-primary-container': '#799dd6',
        'primary-fixed': '#d5e3ff',
        'primary-fixed-dim': '#a7c8ff',
        'on-primary-fixed': '#001b3c',
        'on-primary-fixed-variant': '#1f477b',
        'inverse-primary': '#a7c8ff',

        secondary: '#505f76',
        'on-secondary': '#ffffff',
        'secondary-container': '#d0e1fb',
        'on-secondary-container': '#54647a',
        'secondary-fixed': '#d3e4fe',
        'secondary-fixed-dim': '#b7c8e1',
        'on-secondary-fixed': '#0b1c30',
        'on-secondary-fixed-variant': '#38485d',

        tertiary: '#002133',
        'on-tertiary': '#ffffff',
        'tertiary-container': '#003751',
        'on-tertiary-container': '#0fa5e9',
        'tertiary-fixed': '#c9e6ff',
        'tertiary-fixed-dim': '#89ceff',
        'on-tertiary-fixed': '#001e2f',
        'on-tertiary-fixed-variant': '#004c6e',

        error: '#ba1a1a',
        'on-error': '#ffffff',
        'error-container': '#ffdad6',
        'on-error-container': '#93000a',

        surface: '#f8f9fb',
        'surface-dim': '#d9dadc',
        'surface-bright': '#f8f9fb',
        'surface-container-lowest': '#ffffff',
        'surface-container-low': '#f3f4f6',
        'surface-container': '#edeef0',
        'surface-container-high': '#e7e8ea',
        'surface-container-highest': '#e1e2e4',
        'surface-variant': '#e1e2e4',
        'surface-tint': '#3a5f94',
        'on-surface': '#191c1e',
        'on-surface-variant': '#43474f',
        'inverse-surface': '#2e3132',
        'inverse-on-surface': '#f0f1f3',

        background: '#f8f9fb',
        'on-background': '#191c1e',

        outline: '#737780',
        'outline-variant': '#c3c6d1',
      },
      fontSize: {
        'display-sm': ['24px', { lineHeight: '32px', letterSpacing: '-0.02em', fontWeight: '600' }],
        'headline-md': ['18px', { lineHeight: '28px', fontWeight: '600' }],
        'title-sm': ['14px', { lineHeight: '20px', fontWeight: '600' }],
        'body-md': ['14px', { lineHeight: '20px', fontWeight: '400' }],
        'body-sm': ['13px', { lineHeight: '18px', fontWeight: '400' }],
        'label-xs': ['12px', { lineHeight: '16px', letterSpacing: '0.01em', fontWeight: '500' }],
        'table-data': ['13px', { lineHeight: '16px', fontWeight: '400' }],
      },
      borderRadius: {
        DEFAULT: '0.25rem',
        sm: '0.125rem',
        md: '0.375rem',
        lg: '0.5rem',
        xl: '0.75rem',
        full: '9999px',
      },
      spacing: {
        'container-margin': '24px',
        unit: '4px',
        gutter: '16px',
        'stack-compact': '8px',
        'stack-default': '16px',
      },
      boxShadow: {
        'level-2': '0px 4px 6px -1px rgba(0, 0, 0, 0.05)',
        'level-3': '0px 10px 15px -3px rgba(0, 0, 0, 0.1)',
        'side-panel': '-4px 0 15px -3px rgba(0, 0, 0, 0.05)',
      },
    },
  },
  plugins: [],
}

export default config
