// Calendario de seguimiento de una postulación: día 5 pasa a "Seguimiento" (aviso previo), día 7 primer
// correo, día 14 segundo, día 21 "No Respondido". Mantener sincronizado con el backend (cron followup-reminders).

const DAY = 24 * 60 * 60 * 1000

export interface FollowupItem {
  status: string
  createdAt: number
  // Día en que pasó a "postulado"; sin historial se usa la creación de la tarjeta
  appliedAt?: number
  followup1At?: number | null
  followup2At?: number | null
  replyType?: string | null
}

export const daysSince = (item: FollowupItem, now: number) => Math.floor((now - (item.appliedAt ?? item.createdAt)) / DAY)

// true si hoy toca escribirle a la empresa: en seguimiento, sin respuesta y sin haber marcado ese envío
export function isFollowupDue(item: FollowupItem, now: number): boolean {
  if (item.status !== 'seguimiento' || item.replyType || item.followup2At) return false
  const days = daysSince(item, now)
  if (days >= 14) return true
  return days >= 7 && !item.followup1At
}

export type FollowupTone = 'wait' | 'first' | 'second' | 'done'

const inDays = (n: number, what: string) => (n === 1 ? `Mañana toca ${what}` : `En ${n} días toca ${what}`)

// El aviso que ve la persona en la tarjeta
export function followupNotice(days: number, followup1At?: number | null, followup2At?: number | null): { text: string; tone: FollowupTone } {
  if (followup2At) return { text: '✅ Segundo seguimiento enviado. Espera su respuesta', tone: 'done' }
  if (days >= 14) return { text: '📧 Envía tu segundo correo de seguimiento', tone: 'second' }
  if (followup1At) return { text: `✅ Primer seguimiento enviado. ${inDays(14 - days, 'el segundo')}`, tone: 'done' }
  if (days >= 7) return { text: '✉️ Envía tu primer correo de seguimiento', tone: 'first' }
  return { text: `⏳ ${inDays(7 - days, 'tu primer seguimiento')}`, tone: 'wait' }
}
