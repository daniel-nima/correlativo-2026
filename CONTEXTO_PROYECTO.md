# Contexto del Proyecto — Correlativo Inventario 2026 (UNI)

> **Para el asistente en un nuevo chat:** Lee este archivo completo antes de hacer cambios. Resume toda la arquitectura, decisiones técnicas, hardware físico y próximos pasos de este proyecto.

---

## 1. Resumen del proyecto
- **Nombre:** `correlativo-2026`
- **Ruta local:** `c:\CLAUDE\JAIME\correlativo-2026`
- **Repositorio GitHub:** `https://github.com/daniel-nima/correlativo-2026.git` (rama `main`)
- **Autor Git obligatorio:** `danielgustavonima <maravilla30105@gmail.com>`
- **Propósito:** Sistema web independiente (Next.js 15 + React 19 + Tailwind CSS + TypeScript) para la **Oficina de Control Patrimonial de la Universidad Nacional de Ingeniería (UNI)**, dedicado a generar, imprimir, entregar por cargo y auditar etiquetas de **Correlativo de Inventario 2026** (`000001`, `000002`, …, `001001`, etc.).
- **Relación con `etiquetas-uni`:** Separado por pedido de jefatura para tener su propia web, su propio control de acceso, contador global, cargos y auditoría.

---

## 2. Impresora física e impresión en la nube (YA FUNCIONANDO)
- **Impresora principal:** **Zebra ZT411** (203 dpi, 2 columnas por fila, etiqueta física `5.2 × 2.6 cm` = `420 × 207 dots`, Link-OS 7.3).
- **Impresión directa vía Zebra Cloud (SendFileToPrinter API):**
  - Endpoint protegido con sesión Supabase: `app/api/zebra/cloud-print/route.ts` (cliente: `lib/impresion/zebra-cloud.ts`).
  - Variables en `.env.local` (**NUNCA subir `.env.local` ni `*.env` a Git**) y en Vercel *Environment Variables* (tipo *Secret*): `ZEBRA_API_KEY`, `ZEBRA_TENANT`, `ZEBRA_ZT411_SN`.
  - En HTTPS (Vercel), `lib/contexts/ZebraContext.tsx` **nunca** sondea `localhost:9101` automáticamente (evita el aviso de acceso a la red local de Chrome); Browser Print solo corre bajo demanda manual para respaldo USB (ZD230).
- **Regla crítica:** **NUNCA enviar trabajos físicos a la impresora sin confirmación explícita del usuario.**

---

## 3. Diseño oficial aprobado de la etiqueta (BLOQUEADO)
- **Fijado como base en `lib/render/zpl-correlativo.ts` (`CAJAS_CORRELATIVO_BASE`, `ESTILO_CORRELATIVO_BASE`, claves `v4-aprobado`):**
  - **Cabecera UNI:** `UNIVERSIDAD NACIONAL DE INGENIERIA` — Coolvetica, `23 dots`, normal, espaciado `0`, `X: 30, Y: 45`
  - **Escudo UNI:** `96 × 118 dots` (Grande), `X: 23, Y: 71`
  - **Nº Correlativo:** Coolvetica, `60 dots`, ancho `88%`, grosor `Extra`, espaciado `+4 dots`, `X: 112, Y: 79`
  - **Código de barras Code 128:** alto `36 dots`, `Compacto (2)`, `X: 115, Y: 141`
  - **Año lateral (`2026`):** Coolvetica, `42 dots`, negrita, espaciado `0`, `X: 324, Y: 68`
  - **Texto lateral (`INVENTARIO`):** Coolvetica, `22 dots`, espaciado `0`, `X: 368, Y: 68`
- **Bloqueo del editor (`components/ApartadoCorrelativo.tsx`):**
  - La pestaña **🎨 Personalizar diseño** arranca bloqueada (solo lectura) y exige confirmación explícita (`🔓 Desbloquear para editar…`) antes de permitir cambios.
- **Nota física:** Evitar bloques negros sólidos grandes porque el ribbon se corre al rozar.

---

## 4. Supabase: Autenticación, Base de Datos y Módulos YA IMPLEMENTADOS
- **Variables de entorno (tipo *Config* en Vercel):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- **Inicio de sesión (`components/LoginSupabase.tsx` + `lib/supabase/` + `middleware.ts`):**
  - Login sin escribir `@uni.pe` (ej. `superadmin` → agrega `@uni.pe` automáticamente; también acepta correos completos con `@`).
  - Cabecera muestra el usuario corto + botón **Cerrar sesión**.
- **Keep-alive automático (`vercel.json` + `app/api/keepalive/route.ts`):**
  - Vercel Cron cada lunes y jueves (`0 13 * * 1,4`, 8:00 AM Lima) hace ping a Supabase Auth y REST para que el plan gratuito nunca se pause por 7 días de inactividad.
- **Módulos activos:**
  1. **🖨 Imprimir rápido (`app/api/correlativo/estado/route.ts`):**
     - Lote base ya impreso: `000001`–`001000` (`CORRELATIVO_BASE_IMPRESO = 1000`).
     - Contador global sincronizado con **Supabase Realtime**.
     - **Alerta y confirmación de reimpresión:** si se elige un rango ya impreso (ej. `200`–`300`), avisa qué sub-rango ya salió y a qué persona/cargo fue entregado, exigiendo confirmación antes de reimprimir.
  2. **📦 Cargos y Conteo (`components/ApartadoCargos.tsx`, `app/api/correlativo/cargos`, `personas`, `lib/impresion/cargo-imprimible.ts`):**
     - Conteo global (impresas, entregadas en cargos, impresas sin entregar, devueltas/anuladas).
     - Validación de rangos (bloquea solapes; si falta imprimir un rango ofrece imprimir los faltantes directo en la ZT411 con confirmación).
     - Continuación automática al siguiente número libre tras cada cargo.
     - **Acta / Cargo A4 oficial para firma** con responsable de entrega fijo: **GUILLEN ROMANI CESAR AUGUSTO** (`DNI: 09631167`, *Responsable · Oficina de Control Patrimonial — UNI*).
     - Registro de **devoluciones** (liberan el rango al stock) y **etiquetas dañadas/anuladas**.
  3. **🔍 Control y Cruce (`components/ApartadoControl.tsx`, `lib/correlativo/parser-cruce.ts`, `cruce.ts`, `app/api/correlativo/control`):**
     - Sube **Excel (`.xlsx`/`.xls`), CSV, JSON, SQL (`INSERT INTO ...`)** o texto pegado.
     - Clasifica cada etiqueta en: ✅ Válida, 🚨 No impresa (imposible), ⚠️ Impresa sin cargo, 🟠 Anulada, 🔁 Duplicada (dentro del archivo o contra días previos).
     - Avance porcentual por inventariador, exportación CSV y guardado histórico diario en Supabase.
- **Scripts SQL en `supabase/`:** `schema.sql`, `schema_cargos.sql`, `schema_control.sql`, `grants.sql` (todos incluyen RLS, Realtime y `GRANT` a `authenticated`).

---

## 5. Mejoras pendientes (planificadas para entregar por etapas)
> **Nota:** Implementar solo cuando el usuario lo solicite, para dosificar las entregas a la oficina.
1. **Rastreador instantáneo de 1 etiqueta:** buscador rápido donde se escribe un número (ej. `001458`) y muestra en 1 segundo todo su historial: cuándo se imprimió, a qué persona y cargo se entregó, si fue devuelta/anulada y si ya ingresó en un cruce.
2. **Gestión de personal desde la web (editar / desactivar):** modal **⚙ Gestionar personal** dentro de **📦 Cargos y Conteo** para editar nombre/DNI/área o desactivar personal sin entrar al panel de Supabase.
3. **Opcional v2.0 (si jefatura lo pide):**
   - Reporte gerencial Excel (`.xlsx`) multi-hoja (Resumen + Avance por inventariador + Alertas).
   - Acta A4 independiente de Devolución / Cierre de Cargo.
   - Roles de usuario (Admin vs. Operador).

---

## 6. Reglas del entorno local
- **SO / Shell:** Windows con PowerShell 5.1 (usar `;` en vez de `&&`, y `npm.cmd` / `tsc.cmd`).
- **Verificación rápida de tipos:**
  ```powershell
  c:\CLAUDE\JAIME\correlativo-2026\node_modules\.bin\tsc.cmd -p c:\CLAUDE\JAIME\correlativo-2026\tsconfig.json --noEmit
  ```
- **Idioma:** Responder siempre en español claro y conciso.
- **Privacidad:** Nunca commitear `.env.local` ni `*.env` ni exponer claves en el repositorio.
