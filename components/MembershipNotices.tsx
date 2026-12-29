'use client'

import { CalendarClock, Target } from 'lucide-react'
import { COMMITMENT_DAYS, COMMITMENT_GOAL, type Notices } from '@/lib/membershipNotices'
import { useMembershipNotices } from '@/hooks/useMembershipNotices'
import { FIRST_MILESTONE } from '@/lib/goals'

// Enlace para renovar, configurable en Vercel sin tocar código (el mismo que usa la pantalla de sin acceso)
const MEMBERSHIP_URL = process.env.NEXT_PUBLIC_MEMBERSHIP_URL

export function NoticesView({ notices, renewUrl }: { notices: Notices; renewUrl?: string }) {
  const pct = Math.min(100, Math.round((notices.postulaciones / COMMITMENT_GOAL) * 100))
  const enCurso = notices.dia !== null && notices.dia < COMMITMENT_DAYS

  return (
    <div className="space-y-3">
      {notices.mostrarRenovacion && (
        <div
          role="status"
          className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-4"
        >
          <CalendarClock className="w-5 h-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          <p className="flex-1 text-sm text-amber-900 dark:text-amber-200">
            {notices.venceEn === 0
              ? `Tu acceso a PRO vence hoy (${notices.venceFecha}).`
              : `Tu acceso a PRO vence en ${notices.venceEn} ${notices.venceEn === 1 ? 'día' : 'días'} (${notices.venceFecha}).`}
          </p>
          {renewUrl && (
            <a
              href={renewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 rounded-xl bg-[#C89B3C] px-4 py-2 text-xs font-bold text-[#08131F] hover:bg-[#b08833] transition text-center"
            >
              Renovar
            </a>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Target className="w-4 h-4 text-[#C89B3C]" aria-hidden="true" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Tu Reto de 30 días</h2>
          {notices.antes && <span className="text-xs text-slate-500 dark:text-slate-400">· Aún no empieza</span>}
          {enCurso && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              · Día {notices.dia} de {COMMITMENT_DAYS}
            </span>
          )}
        </div>
        <div className="mt-2.5 flex items-center gap-3">
          <div
            className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={COMMITMENT_GOAL}
            aria-valuenow={Math.min(notices.postulaciones, COMMITMENT_GOAL)}
            aria-label="Postulaciones a empresas distintas en los últimos 30 días"
          >
            <div className="h-full bg-[#C89B3C] transition-all duration-700" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
            {notices.postulaciones} de {COMMITMENT_GOAL}
          </span>
        </div>
        {notices.antes && (
          <p role="status" className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
            Tu Reto empieza cuando termines tu perfil y tu CV de la Ruta A. Hazlos primero: el reloj de los 30 días arranca solo cuando los tengas.
          </p>
        )}
        {/* Una sola cadena: con expresiones seguidas de texto en varias líneas el compilador se comía el espacio */}
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {`Meta: ${COMMITMENT_GOAL} postulaciones a empresas distintas en ${COMMITMENT_DAYS} días. Primer hito: ${FIRST_MILESTONE}.`}
        </p>
        <details className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          <summary className="cursor-pointer font-semibold text-blue-700 dark:text-blue-400 py-1">Ver más sobre el Reto</summary>
          <p className="mt-1">
            {`El reto: perfil completo, CV hecho y ${COMMITMENT_GOAL} postulaciones. Mira, encontrar patrocinador no es suerte, es sistema, y el sistema empieza por postular. No te prometo una entrevista ni una visa: esto mide tu avance. Cuenta cuando postulas desde la app o mueves una oferta fuera de “guardadas”.`}
          </p>
        </details>
        {notices.postulaciones >= COMMITMENT_GOAL ? (
          <p role="status" className="mt-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            {`Llegaste a las ${COMMITMENT_GOAL} postulaciones. Esto lo hiciste tú, no yo. Te corresponde la insignia del Reto en la comunidad de Skool, y si quieres que te felicite en un post, avísame (es opcional). Ahora viene lo que casi nadie hace: tu seguimiento a los 7, 14 y 21 días.`}
          </p>
        ) : notices.dia !== null && notices.dia >= COMMITMENT_DAYS ? (
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            {`Llevas ${notices.postulaciones} de ${COMMITMENT_GOAL}, y no pasa nada. Casi siempre hay una razón concreta: no encontrar ofertas, el miedo al inglés o dudar de si una oferta es real. Respóndeme cualquier correo, cuéntame cuál es la tuya y lo vemos juntos.`}
          </p>
        ) : null}
      </div>
    </div>
  )
}

// Dos avisos para la persona, debajo de "Tu prioridad": cuánto lleva de su Reto de 30 días y, solo
// cuando faltan 7 días o menos, que su acceso está por vencer. Son datos reales, sin urgencia inventada.
export default function MembershipNotices({ userId }: { userId: string }) {
  const notices = useMembershipNotices(userId)
  if (!notices) return null
  return <NoticesView notices={notices} renewUrl={MEMBERSHIP_URL} />
}
