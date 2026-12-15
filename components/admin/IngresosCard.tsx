import type { Cobros } from '@/lib/adminPanel'
import { Empty, Pill, SectionTitle, card, subtle } from './ui'

const money = (n: number) => `$${n.toFixed(2)}`
const dia = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }) : 'sin fecha')
const label = 'text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400'
const cifra = 'mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white'

// Ingresos netos: nuevos de la semana, plan de cada miembro y cobros esperados de los próximos 3 meses
export function IngresosCard({ c }: { c: Cobros }) {
  const comision = `${Math.round(c.comision.pct * 100)}% + ${money(c.comision.fijo)}`
  return (
    <div className={card}>
      <SectionTitle help={`Estimado según los accesos del panel, no son cobros reales de Skool. Neto = precio menos la comisión del plan ${c.comision.plan} (${comision} por cobro). No resta el plan mensual de Skool. Los próximos meses suponen que nadie cancela y no incluyen miembros nuevos.`}>
        Ingresos
      </SectionTitle>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <p className={label}>Esta semana (desde el lunes)</p>
          <p className={cifra}>{money(c.semana.neto)}</p>
          <p className={`text-xs ${subtle}`}>
            {c.semana.n} {c.semana.n === 1 ? 'ingreso' : 'ingresos'}: {c.semana.mensuales} mensual · {c.semana.anuales} anual · {money(c.semana.bruto)} antes de comisión
          </p>
        </div>
        <div>
          <p className={label}>Ingreso mensual neto</p>
          <p className={cifra}>{money(c.mensual.neto)}</p>
          <p className={`text-xs ${subtle}`}>
            {c.mensual.n} pagando · {money(c.mensual.bruto)} antes de comisión. El anual cuenta dividido entre 12.
          </p>
        </div>
      </div>

      {c.skool && (
        <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
          <p className={label}>Pagos de Skool a tu banco (estimado)</p>
          <div className="mt-1 grid sm:grid-cols-2 gap-3">
            <div>
              <p className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">{money(c.skool.retenido)}</p>
              <p className={`text-xs ${subtle}`}>Saldo en Skool, aún sin pagar al banco</p>
            </div>
            <div>
              {c.skool.calendario.length === 0 ? (
                <p className={`text-xs ${subtle}`}>No hay pagos pendientes.</p>
              ) : (
                <ul className="space-y-0.5">
                  {c.skool.calendario.map((p) => (
                    <li key={p.fecha} className="text-sm text-slate-800 dark:text-slate-100">
                      <span className="font-semibold tabular-nums">{money(p.neto)}</span>{' '}
                      <span className={`text-xs ${subtle}`}>
                        el {dia(`${p.fecha}T12:00:00-05:00`)} · {p.n} {p.n === 1 ? 'cobro' : 'cobros'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <p className={`mt-2 text-[11px] ${subtle}`}>
            Cálculo del panel: Skool paga cada cobro unos {c.skool.retencionDias} días después, ya sin comisión. La fecha exacta y el saldo real están en Skool, en Payouts.
          </p>
        </div>
      )}

      <p className={`${label} mt-4`}>Cobros recurrentes de los próximos 3 meses</p>
      <ul className="mt-1 grid sm:grid-cols-3 gap-3">
        {c.proximos.map((p) => (
          <li key={p.mes} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <p className="text-xs font-semibold capitalize text-slate-700 dark:text-slate-300">{p.mes}</p>
            <p className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">{money(p.neto)}</p>
            <p className={`text-[11px] ${subtle}`}>
              {p.n} {p.n === 1 ? 'cobro' : 'cobros'} · {money(p.bruto)} bruto
            </p>
          </li>
        ))}
      </ul>

      <p className={`${label} mt-4`}>Plan de cada miembro</p>
      {c.miembros.length === 0 ? (
        <Empty>Aún no hay miembros de pago.</Empty>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {c.miembros.map((m, i) => (
            <li key={`${m.correo}-${i}`} className="py-2 flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[12rem]">
                <p className="text-sm font-semibold text-slate-800 dark:text-white break-all">{m.correo}</p>
                <p className={`text-xs ${subtle}`}>
                  Ingresó: {dia(m.alta)} · Próximo cobro: {dia(m.proximoCobro)}
                </p>
              </div>
              {m.nuevo && <Pill tone="good">Nuevo</Pill>}
              <span className="text-xs font-bold capitalize text-slate-700 dark:text-slate-300">{m.plan}</span>
              <span className="text-sm tabular-nums text-slate-900 dark:text-white">
                {money(m.neto)} <span className={`text-[11px] ${subtle}`}>de {money(m.bruto)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
