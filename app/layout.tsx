import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '900'],
  variable: '--font-inter',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Correlativo Inventario 2026 — UNI',
  description:
    'Sistema independiente de etiquetas correlativas de inventario 2026 · Oficina de Control Patrimonial · UNI',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={inter.variable}>
      <body className="h-full bg-surface text-on-surface antialiased font-sans">{children}</body>
    </html>
  )
}
