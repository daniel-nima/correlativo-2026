# Contexto del Proyecto — Correlativo Inventario 2026 (UNI)

> **Para el asistente en un nuevo chat:** Lee este archivo completo antes de hacer cambios. Resume toda la arquitectura, decisiones técnicas, hardware físico y próximos pasos de este proyecto.

---

## 1. Resumen del proyecto
- **Nombre:** `correlativo-2026`
- **Ruta local:** `c:\CLAUDE\JAIME\correlativo-2026`
- **Repositorio GitHub:** `https://github.com/daniel-nima/correlativo-2026.git` (rama `main`)
- **Autor Git obligatorio:** `danielgustavonima <maravilla30105@gmail.com>`
- **Propósito:** Sistema web independiente (Next.js 15 + React 19 + Tailwind CSS + TypeScript) para la **Oficina de Control Patrimonial de la Universidad Nacional de Ingeniería (UNI)**, dedicado exclusivamente a generar e imprimir etiquetas de **Correlativo de Inventario 2026** (numeradas seguidas: `000001`, `000002`, …, `001001`, etc.).
- **Relación con `etiquetas-uni`:** Anteriormente este módulo vivía dentro de `c:\CLAUDE\JAIME\etiquetas-uni` (que maneja Etiquetas Patrimoniales del SIGA y Etiqueta Institucional). Se separó por pedido de jefatura para tener su propia web, su propio control de acceso y su propio contador global.

---

## 2. Impresora física e impresión en la nube (YA FUNCIONANDO)
- **Impresora principal:** **Zebra ZT411** (203 dpi, 2 columnas por fila, etiqueta física `5.2 × 2.6 cm` = `420 × 207 dots`, Link-OS 7.3).
- **Impresión directa sin Browser Print ni puertos locales:**
  - La ZT411 ya está enlazada a **Zebra Cloud (SendFileToPrinter API)**.
  - Endpoint del servidor: `app/api/zebra/cloud-print/route.ts` (cliente: `lib/impresion/zebra-cloud.ts`).
  - Usa las mismas 3 variables de entorno que `etiquetas-uni`: `ZEBRA_API_KEY`, `ZEBRA_TENANT`, `ZEBRA_ZT411_SN` (guardadas en `.env.local` — **NUNCA subir `.env.local` a Git** — y en Vercel *Environment Variables*).
  - **Importante:** Cuando Zebra Cloud está configurado, `lib/contexts/ZebraContext.tsx` omite sondear `localhost:9101` para evitar alertas de certificado autofirmado («No es seguro») en Chrome.
  - Se conserva respaldo de Zebra Browser Print (`lib/impresion/browser-print.ts`) solo por si alguien usa una Zebra **ZD230 USB**.
- **Regla crítica:** **NUNCA enviar trabajos físicos a la impresora sin confirmación explícita del usuario.**

---

## 3. Diseño de la etiqueta Correlativo 2026 (calibrado al papel)
- **Geometría calibrada (`lib/render/zpl-correlativo.ts`):**
  - Cabecera superior 1 línea: `UNIVERSIDAD NACIONAL DE INGENIERIA`
  - Escudo UNI a la izquierda (`lib/config/sello-correlativo-zpl.ts`, `96×118 dots` por defecto, redimensionable libremente de `40..140 dots` rasterizado a `^GFA`)
  - Número correlativo grande centrado (`54 dots` de alto) + Código de barras Code 128 compacto debajo
  - Lateral derecho rotado 90° horario (`^A0R`): `2026` grande + `INVENTARIO`
- **Tipografías personalizadas (`public/fonts/` + `app/globals.css`):**
  - `Coolvetica-Rg.otf`, `Coolvetica-Cond.otf`, `Coolvetica-HvComp.otf`, `Matcha-Squishy.otf`, `medio.otf` + `LiberationSansNarrow-Regular.ttf`.
  - Rasterizador 1-bit `<canvas>` → ZPL `^GFA` en `lib/render/texto-gfa.ts` (permite elegir fuente individual por bloque y ajustar espaciado entre letras `-4..+14`).
- **Interfaz (`components/ApartadoCorrelativo.tsx`):**
  - Pestaña por defecto **🖨 Imprimir rápido** (simple para uso diario: *¿Desde qué número?*, *¿Cuántas etiquetas?*, atajos `+50 / +100 / +200 / +500`, vista previa y botones *Imprimir* / *Imprimir prueba*).
  - Pestaña **🎨 Personalizar diseño** (estudio visual arrastrable con mouse/flechas, tipografías, espaciado, tamaño libre del escudo).
  - Pestañas **👁 Ver rollo** y **📋 Historial**.
- **Nota de diseño físico:** El usuario pidió evitar bloques negros sólidos grandes en la etiqueta porque la tinta del ribbon se corre/borra al rozar.

---

## 4. Estado actual del contador (MUY IMPORTANTE)
- **Lote ya impreso físicamente:** del **`000001` al `001000`** (`1000` etiquetas).
- En `lib/render/zpl-correlativo.ts`, `CORRELATIVO_BASE_IMPRESO = 1000` ya está fijado como base inicial para que el siguiente número recomendado arranque en **`001001`**.
- **Nota:** Se quitó la clave simple por PIN porque el usuario quiere usar **Supabase** para seguridad (autenticación) y base de datos global.

---

## 5. Próximo objetivo a implementar en el nuevo chat (Supabase)
El usuario quiere conectar **Supabase** a este proyecto para dos cosas:
1. **Seguridad / Login con Supabase Auth:**
   - Pantalla de inicio de sesión con correo y contraseña (solo usuarios creados/autorizados en Supabase) antes de acceder a `ApartadoCorrelativo`.
   - Botón de **Cerrar sesión** en la cabecera y mostrar qué usuario imprimió cada lote.
2. **Contador global e historial compartido en Supabase Postgres:**
   - Reemplazar la implementación actual de `app/api/correlativo/estado/route.ts` (que actualmente está preparada para Upstash Redis) por consultas a **Supabase Postgres**.
   - Tablas sugeridas:
     - `correlativo_estado` (1 fila con `ultimo_impreso` empezando en `1000`, `digitos`, `prefijo`, `titulo_lateral`, `anio_lateral`, `updated_at`)
     - `correlativo_historial` (registro de cada tanda impresa: `id`, `desde`, `hasta`, `cantidad`, `desde_formateado`, `hasta_formateado`, `impresora`, `usuario_email`, `nota`, `created_at` — con el lote inicial `1–1000` sembrado)
   - Así todas las computadoras autorizadas verán en tiempo real el mismo último número impreso y quién imprimió cada lote.

---

## 6. Reglas del entorno local
- **SO / Shell:** Windows con PowerShell 5.1 (usar `;` en vez de `&&`, y `npm.cmd` / `tsc.cmd` en lugar de scripts `.ps1`).
- **Verificación rápida de tipos:**
  ```powershell
  c:\CLAUDE\JAIME\correlativo-2026\node_modules\.bin\tsc.cmd -p c:\CLAUDE\JAIME\correlativo-2026\tsconfig.json --noEmit
  ```
- **Idioma:** Responder siempre en español claro y conciso.
- **Privacidad:** Nunca commitear `.env.local` ni exponer claves en el repositorio.
