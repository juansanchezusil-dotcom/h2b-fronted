// Calendario del Reto de 30 días. El Reto empieza cuando la persona termina su perfil y el CV de su ruta
// principal: la base fija profiles.reto_inicio_el una sola vez. Antes de eso no hay día ni semana.
// Mismo cálculo en el backend: src/admin/reto.ts. Si se cambia allá, cambiarlo aquí también.

const DAY = 24 * 60 * 60 * 1000

// profiles.reto_inicio_el (texto ISO) -> milisegundos; null si aún no empieza
export function retoInicioMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  return Number.isFinite(t) ? t : null
}

const fmt = (ms: number) => new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short', timeZone: 'America/Lima' }).replace('.', '')

// "1–7 ene" para la semana n (1 a 3) de un Reto que empezó en inicio
export function semanaFechas(inicio: number, week: number): string {
  const from = inicio + (week - 1) * 7 * DAY
  const to = from + 6 * DAY
  const a = fmt(from)
  const b = fmt(to)
  const [dayA, monthA] = a.split(' ')
  const [dayB, monthB] = b.split(' ')
  return monthA === monthB ? `${dayA}–${dayB} ${monthB}` : `${a} – ${b}`
}

// Semana del Reto en la que está hoy: 0 si aún no empieza, 1 a 3 las semanas del plan (la 3 sigue hasta el día 30)
export function semanaActual(now: number, inicio: number | null): 0 | 1 | 2 | 3 {
  if (inicio === null) return 0
  const d = Math.max(0, Math.floor((now - inicio) / DAY))
  return d < 7 ? 1 : d < 14 ? 2 : 3
}
