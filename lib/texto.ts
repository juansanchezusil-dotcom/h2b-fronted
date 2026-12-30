// Arreglos solo para mostrar. Lo guardado no cambia: las claves del CRM usan el texto original.

const SOC_CODE = /^\d{2}-\d{4}(\.\d+)?\s+/
const SIGLAS = new Set(['CDL', 'HVAC', 'USA', 'US', 'LLC', 'II', 'III', 'IV', 'BBQ', 'RV'])

// "ROOFING LABORER" -> "Roofing Laborer", "35-3023.00 Fast Food Workers" -> "Fast Food Workers"
export function puestoLegible(texto: string | null | undefined): string {
  const limpio = (texto || '').replace(SOC_CODE, '').trim()
  const todoIgual = limpio === limpio.toUpperCase() || limpio === limpio.toLowerCase()
  if (!todoIgual) return limpio
  return limpio.replace(/[\p{L}']+/gu, (p) => (SIGLAS.has(p.toUpperCase()) ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1).toLowerCase()))
}
