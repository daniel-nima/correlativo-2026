import type { CargoCorrelativo } from '@/lib/correlativo/rangos'
import { formatearNumeroCorrelativo } from '@/lib/render/zpl-correlativo'
import { formatearUsuarioCorto } from '@/lib/supabase/config'

export const RESPONSABLE_ENTREGA_OFICIAL = {
  nombre: 'GUILLEN ROMANI CESAR AUGUSTO',
  dni: '09631167',
  cargo: 'Responsable · Oficina de Control Patrimonial — UNI',
}

function esc(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function abrirCargoImprimible(cargo: CargoCorrelativo): void {
  if (typeof window === 'undefined') return

  const fecha = new Date(cargo.createdAt)
  const fechaStr = fecha.toLocaleDateString('es-PE', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
  const horaStr = fecha.toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
  })

  const totalDevueltas = (cargo.incidencias ?? [])
    .filter((i) => i.tipo === 'devolucion')
    .reduce((acc, i) => acc + i.cantidad, 0)
  const totalAnuladas = (cargo.incidencias ?? [])
    .filter((i) => i.tipo === 'anulada')
    .reduce((acc, i) => acc + i.cantidad, 0)
  const netoVigente = Math.max(0, cargo.cantidad - totalDevueltas)

  const filasIncidencias = (cargo.incidencias ?? [])
    .map((inc) => {
      const d = formatearNumeroCorrelativo(inc.desde, cargo.digitos, cargo.prefijo)
      const h = formatearNumeroCorrelativo(inc.hasta, cargo.digitos, cargo.prefijo)
      const tipo = inc.tipo === 'devolucion' ? 'Devolución' : 'Anulada / Dañada'
      const fInc = new Date(inc.createdAt).toLocaleDateString('es-PE')
      return `
        <tr>
          <td>${esc(fInc)}</td>
          <td>${esc(tipo)}</td>
          <td class="mono">${esc(d)} → ${esc(h)}</td>
          <td class="num">${inc.cantidad}</td>
          <td>${esc(inc.motivo || '—')}</td>
        </tr>
      `
    })
    .join('')

  const logoUrl = `${window.location.origin}/logo-uni.png`
  const entregadoPor = formatearUsuarioCorto(cargo.entregadoPorEmail)

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${esc(cargo.numeroCargo)} — ${esc(cargo.personaNombre)}</title>
  <style>
    @page { size: A4; margin: 18mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #111827;
      margin: 0;
      padding: 20px;
      background: #f3f4f6;
    }
    .hoja {
      max-width: 780px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #d1d5db;
      padding: 32px 36px;
    }
    .barra-acciones {
      max-width: 780px;
      margin: 0 auto 14px;
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }
    .btn {
      border: 1px solid #1f2937;
      background: #111827;
      color: #fff;
      padding: 8px 16px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-sec {
      background: #fff;
      color: #111827;
    }
    .cabecera {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px solid #7f1d1d;
      padding-bottom: 14px;
      gap: 16px;
    }
    .uni {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .uni img {
      width: 58px;
      height: 58px;
      object-fit: contain;
    }
    .uni h1 {
      margin: 0;
      font-size: 16px;
      letter-spacing: 0.02em;
      color: #7f1d1d;
    }
    .uni p {
      margin: 3px 0 0;
      font-size: 12px;
      color: #374151;
      font-weight: 600;
    }
    .num-cargo {
      text-align: right;
      border: 1.5px solid #7f1d1d;
      border-radius: 8px;
      padding: 8px 14px;
      background: #fef2f2;
    }
    .num-cargo .etiq {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #991b1b;
      font-weight: 700;
    }
    .num-cargo .val {
      font-family: Consolas, monospace;
      font-size: 16px;
      font-weight: 800;
      color: #7f1d1d;
      margin-top: 2px;
    }
    .titulo {
      text-align: center;
      margin: 22px 0 18px;
    }
    .titulo h2 {
      margin: 0;
      font-size: 17px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .titulo p {
      margin: 4px 0 0;
      font-size: 12px;
      color: #4b5563;
    }
    .seccion {
      margin-top: 18px;
    }
    .seccion h3 {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #7f1d1d;
      border-bottom: 1px solid #e5e7eb;
      padding-bottom: 4px;
      margin: 0 0 10px;
    }
    .grid-datos {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px 20px;
      font-size: 13px;
    }
    .dato label {
      display: block;
      font-size: 11px;
      color: #6b7280;
      text-transform: uppercase;
    }
    .dato strong {
      display: block;
      margin-top: 2px;
      font-size: 14px;
      color: #111827;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      margin-top: 6px;
    }
    th, td {
      border: 1px solid #d1d5db;
      padding: 8px 10px;
      text-align: left;
    }
    th {
      background: #f9fafb;
      font-size: 11px;
      text-transform: uppercase;
      color: #374151;
    }
    .mono { font-family: Consolas, monospace; font-weight: 700; }
    .num { text-align: right; font-family: Consolas, monospace; font-weight: 700; }
    .compromiso {
      margin-top: 20px;
      padding: 12px 14px;
      background: #f9fafb;
      border-left: 3px solid #7f1d1d;
      font-size: 12px;
      line-height: 1.5;
      color: #374151;
    }
    .firmas {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 44px;
      margin-top: 64px;
    }
    .firma-box {
      text-align: center;
      font-size: 12px;
    }
    .firma-linea {
      border-top: 1px solid #111827;
      padding-top: 8px;
      margin-bottom: 4px;
      font-weight: 700;
      text-transform: uppercase;
      font-size: 11px;
      letter-spacing: 0.04em;
    }
    .firma-sub {
      color: #4b5563;
      font-size: 11.5px;
      line-height: 1.4;
    }
    .pie {
      margin-top: 32px;
      padding-top: 10px;
      border-top: 1px dashed #d1d5db;
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: #6b7280;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .hoja { border: none; padding: 0; max-width: none; }
      .barra-acciones { display: none; }
    }
  </style>
</head>
<body>
  <div class="barra-acciones">
    <button class="btn btn-sec" onclick="window.close()">Cerrar</button>
    <button class="btn" onclick="window.print()">🖨 Imprimir / Guardar PDF</button>
  </div>

  <div class="hoja">
    <div class="cabecera">
      <div class="uni">
        <img src="${esc(logoUrl)}" alt="Escudo UNI" />
        <div>
          <h1>UNIVERSIDAD NACIONAL DE INGENIERÍA</h1>
          <p>Oficina de Control Patrimonial · Inventario 2026</p>
        </div>
      </div>
      <div class="num-cargo">
        <div class="etiq">Cargo de Entrega</div>
        <div class="val">${esc(cargo.numeroCargo)}</div>
      </div>
    </div>

    <div class="titulo">
      <h2>Acta de Entrega de Etiquetas Correlativas 2026</h2>
      <p>Lima, ${esc(fechaStr)} — ${esc(horaStr)}</p>
    </div>

    <div class="seccion">
      <h3>1. Datos del Receptor</h3>
      <div class="grid-datos">
        <div class="dato">
          <label>Nombre completo</label>
          <strong>${esc(cargo.personaNombre)}</strong>
        </div>
        <div class="dato">
          <label>DNI</label>
          <strong>${esc(cargo.personaDni || '—')}</strong>
        </div>
        <div class="dato">
          <label>Área / Facultad</label>
          <strong>${esc(cargo.personaArea || '—')}</strong>
        </div>
        <div class="dato">
          <label>Estado del cargo</label>
          <strong>${cargo.estado === 'activo' ? 'VIGENTE' : 'ANULADO'}</strong>
        </div>
      </div>
    </div>

    <div class="seccion">
      <h3>2. Detalle del Lote Entregado</h3>
      <table>
        <thead>
          <tr>
            <th>Concepto</th>
            <th>Desde</th>
            <th>Hasta</th>
            <th style="text-align:right">Cantidad</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Etiquetas Correlativas de Inventario 2026 (UNI)</td>
            <td class="mono">${esc(cargo.desdeFormateado)}</td>
            <td class="mono">${esc(cargo.hastaFormateado)}</td>
            <td class="num">${cargo.cantidad.toLocaleString('es-PE')}</td>
          </tr>
        </tbody>
      </table>
      ${
        cargo.observaciones
          ? `<p style="margin-top:8px;font-size:12px;color:#374151;"><strong>Observaciones:</strong> ${esc(
              cargo.observaciones
            )}</p>`
          : ''
      }
    </div>

    ${
      filasIncidencias
        ? `
      <div class="seccion">
        <h3>3. Devoluciones / Etiquetas Anuladas Registradas</h3>
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Tipo</th>
              <th>Rango</th>
              <th style="text-align:right">Cant.</th>
              <th>Motivo</th>
            </tr>
          </thead>
          <tbody>${filasIncidencias}</tbody>
        </table>
        <p style="margin-top:8px;font-size:12px;color:#111827;">
          <strong>Resumen neto:</strong> Entregadas ${cargo.cantidad} · Devueltas ${totalDevueltas} · Anuladas/Dañadas ${totalAnuladas} · <strong>Vigentes en poder del receptor: ${netoVigente}</strong>
        </p>
      </div>
    `
        : ''
    }

    <div class="compromiso">
      El receptor declara haber recibido conforme el lote de etiquetas correlativas arriba detallado,
      comprometiéndose a su uso exclusivo en el proceso de <strong>Inventario Patrimonial 2026</strong>,
      así como a devolver los sobrantes y reportar cualquier etiqueta dañada o anulada a la
      Oficina de Control Patrimonial.
    </div>

    <div class="firmas">
      <div class="firma-box">
        <div class="firma-linea">Entregado por</div>
        <div class="firma-sub">
          <strong>${esc(RESPONSABLE_ENTREGA_OFICIAL.nombre)}</strong><br />
          DNI: ${esc(RESPONSABLE_ENTREGA_OFICIAL.dni)}<br />
          ${esc(RESPONSABLE_ENTREGA_OFICIAL.cargo)}
        </div>
      </div>
      <div class="firma-box">
        <div class="firma-linea">Recibido conforme</div>
        <div class="firma-sub">
          ${esc(cargo.personaNombre)}<br />
          DNI: ${esc(cargo.personaDni || '________________')}<br />
          ${esc(cargo.personaArea || '')}
        </div>
      </div>
    </div>

    <div class="pie">
      <span>Sistema Correlativo Inventario 2026 — UNI · Registrado por: ${esc(entregadoPor)}</span>
      <span>${esc(cargo.numeroCargo)} · Generado el ${esc(fechaStr)}</span>
    </div>
  </div>

  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>
</body>
</html>`

  const win = window.open('', '_blank', 'width=860,height=960')
  if (!win) {
    alert('El navegador bloqueó la ventana de impresión. Permite ventanas emergentes para imprimir el cargo.')
    return
  }
  win.document.open()
  win.document.write(html)
  win.document.close()
}
