'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw, Radar, Check } from 'lucide-react'
import { aiFetch } from '@/lib/aiFetch'
import { errorMessage } from '@/lib/errors'

type Estado = 'activo' | 'enfriandose' | 'en_riesgo' | 'inactivo' | 'nunca_entro'

interface Miembro {
  email: string
  nombre: string | null
  estado: Estado
  diasSinEntrar: number | null
  fuenteVisita: 'app' | 'login' | null
  postulaciones30: number
  diasParaVencer: number | null
  origen: string | null
  sinArrancar: boolean
  estancado: boolean
  porVencer: boolean
  pasos?: { passport: boolean; ds160: boolean }
  prioridadRenovacion: boolean
  compromiso: { dia: number | null; antes?: boolean; llegoAlDia30: boolean; califica: boolean | null; faltan: string[] }
  acelerador: { candidato: boolean; motivos: string[] }
  casoExito: boolean
  insigniaPendiente?: boolean
  insigniaEl?: string | null
  contactadoEl: string | null
  canalContacto?: string | null
  diasDesdeContacto: number | null
  nota: string | null
  porContactar: boolean
}

interface RadarData {
  config: { goal: number; commitmentDays: number; coolingDays: number; riskDays: number; inactiveDays: number; contactCooldownDays: number }
  resumen: {
    total: number
    porEstado: Record<Estado, number>
    sinArrancar: number
    estancados: number
    porVencer: number
    prioridadRenovacion: number
    califican: number
    noCalifican: number
    porContactar: number
    candidatosAcelerador: number
    casosExito: number
    insigniasPendientes?: number
  }
  miembros: Miembro[]
  generado: string
}

type Filtro = 'todos' | Estado | 'por_contactar' | 'acelerador' | 'exito' | 'insignia' | 'por_vencer' | 'renovacion' | 'sin_arrancar' | 'estancado'

const ESTADOS: Record<Estado, { label: string; badge: string }> = {
  activo: { label: 'Activo', badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' },
  enfriandose: { label: 'Enfriándose', badge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' },
  en_riesgo: { label: 'En riesgo', badge: 'bg-orange-100 text-orange-700 dark:bg-orange-500/10 dark:text-orange-400' },
  inactivo: { label: 'Inactivo', badge: 'bg-rose-100 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400' },
  nunca_entro: { label: 'Nunca entró', badge: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300' },
}

const tag = 'text-[11px] font-bold rounded-full px-2 py-0.5'
const neutralTag = `${tag} bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300`

const pluralDias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`

function visita(m: Miembro) {
  if (m.diasSinEntrar === null) return 'Nunca'
  const base = m.diasSinEntrar === 0 ? 'Hoy' : m.diasSinEntrar === 1 ? 'Ayer' : `Hace ${pluralDias(m.diasSinEntrar)}`
  return m.fuenteVisita === 'login' ? `${base} (inicio de sesión)` : base
}

function vence(m: Miembro) {
  if (m.diasParaVencer === null) return 'Sin vencimiento'
  if (m.diasParaVencer < 0) return `Venció hace ${pluralDias(-m.diasParaVencer)}`
  if (m.diasParaVencer === 0) return 'Vence hoy'
  return `En ${pluralDias(m.diasParaVencer)}`
}

function compromiso(m: Miembro, commitmentDays: number) {
  const c = m.compromiso
  if (!c.llegoAlDia30) return c.antes ? 'Aún sin perfil o CV' : c.dia === null ? '—' : `Día ${c.dia} de ${commitmentDays}`
  return c.califica ? 'Completó el reto' : `Aún le falta: ${c.faltan.join(', ')}`
}

const CANALES: { id: string; label: string }[] = [
  { id: 'skool', label: 'Skool (recomendado)' },
  { id: 'correo', label: 'Correo' },
  { id: 'telefono', label: 'Teléfono o WhatsApp' },
  { id: 'otro', label: 'Otro' },
]
const canalCorto = (id?: string | null) => (id === 'skool' ? 'Skool' : id === 'correo' ? 'correo' : id === 'telefono' ? 'teléfono' : id === 'otro' ? 'otro canal' : '')

function contacto(m: Miembro) {
  if (m.diasDesdeContacto === null) return 'Sin contactar'
  const cuando = m.diasDesdeContacto === 0 ? 'hoy' : m.diasDesdeContacto === 1 ? 'ayer' : `hace ${pluralDias(m.diasDesdeContacto)}`
  return `Contactado ${cuando}${m.canalContacto ? ` por ${canalCorto(m.canalContacto)}` : ''}`
}

function pasaFiltro(m: Miembro, f: Filtro) {
  switch (f) {
    case 'todos':
      return true
    case 'por_contactar':
      return m.porContactar
    case 'acelerador':
      return m.acelerador.candidato
    case 'exito':
      return m.casoExito
    case 'insignia':
      return !!m.insigniaPendiente
    case 'por_vencer':
      return m.porVencer
    case 'renovacion':
      return m.prioridadRenovacion
    case 'sin_arrancar':
      return m.sinArrancar
    case 'estancado':
      return m.estancado
    default:
      return m.estado === f
  }
}

export default function RadarPanel() {
  const [data, setData] = useState<RadarData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [filtro, setFiltro] = useState<Filtro>('todos')
  // Correo al que se le está escribiendo la nota de contacto, y la nota
  const [editando, setEditando] = useState<string | null>(null)
  const [nota, setNota] = useState('')
  const [canal, setCanal] = useState('skool')
  const [guardando, setGuardando] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await aiFetch('/api/admin/radar')
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar el radar.')
      setData(body)
    } catch (err) {
      setError(errorMessage(err, 'No se pudo cargar el radar.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Carga inicial de datos al abrir el panel; load() es la misma función del botón Actualizar
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const guardarContacto = async (email: string, deshacer = false) => {
    setGuardando(true)
    setError(null)
    try {
      const res = await aiFetch('/api/admin/contacto', {
        method: deshacer ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(deshacer ? { email } : { email, nota, canal }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'No se pudo guardar.')
      setEditando(null)
      setNota('')
      setCanal('skool')
      await load()
    } catch (err) {
      setError(errorMessage(err, 'No se pudo guardar.'))
    } finally {
      setGuardando(false)
    }
  }

  const guardarInsignia = async (email: string, deshacer = false) => {
    setGuardando(true)
    setError(null)
    try {
      const res = await aiFetch('/api/admin/insignia', {
        method: deshacer ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'No se pudo guardar.')
      await load()
    } catch (err) {
      setError(errorMessage(err, 'No se pudo guardar.'))
    } finally {
      setGuardando(false)
    }
  }

  const chips: { id: Filtro; label: string; n: number }[] = data
    ? [
        { id: 'todos', label: 'Todos', n: data.resumen.total },
        { id: 'por_contactar', label: 'Por contactar', n: data.resumen.porContactar },
        { id: 'acelerador', label: 'Candidatos Accelerator', n: data.resumen.candidatosAcelerador },
        { id: 'renovacion', label: 'Renovación urgente', n: data.resumen.prioridadRenovacion },
        { id: 'por_vencer', label: 'Por vencer', n: data.resumen.porVencer },
        { id: 'nunca_entro', label: 'Nunca entró', n: data.resumen.porEstado.nunca_entro },
        { id: 'sin_arrancar', label: 'Sin arrancar', n: data.resumen.sinArrancar },
        { id: 'en_riesgo', label: 'En riesgo', n: data.resumen.porEstado.en_riesgo },
        { id: 'inactivo', label: 'Inactivos', n: data.resumen.porEstado.inactivo },
        { id: 'enfriandose', label: 'Enfriándose', n: data.resumen.porEstado.enfriandose },
        { id: 'estancado', label: 'Estancados', n: data.resumen.estancados },
        { id: 'activo', label: 'Activos', n: data.resumen.porEstado.activo },
        { id: 'insignia', label: 'Falta la insignia', n: data.resumen.insigniasPendientes ?? 0 },
        { id: 'exito', label: 'Casos de éxito', n: data.resumen.casosExito },
      ]
    : []

  const visibles = data ? data.miembros.filter((m) => pasaFiltro(m, filtro)) : []

  return (
    <section aria-labelledby="radar-titulo" className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="radar-titulo" className="flex items-center gap-2 text-lg font-bold text-slate-800 dark:text-white">
            <Radar className="w-5 h-5 text-[#C89B3C]" aria-hidden="true" /> Radar de actividad
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Quién se está enfriando, a quién renovar y a quién escribirle. Ordenado por prioridad.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="shrink-0 flex items-center gap-1.5 text-xs font-semibold text-[#0B4079] dark:text-[#C89B3C] hover:underline disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Actualizar
        </button>
      </div>

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {loading && !data && (
        <div className="flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400 py-6">
          <Loader2 className="w-4 h-4 animate-spin" /> Calculando...
        </div>
      )}

      {data && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar miembros">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={filtro === c.id}
                onClick={() => setFiltro(c.id)}
                className={`text-xs font-semibold rounded-full border px-3 py-1 transition ${
                  filtro === c.id
                    ? 'border-[#C89B3C] bg-amber-50 dark:bg-amber-500/10 text-[#08131F] dark:text-amber-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                } ${c.n === 0 && filtro !== c.id ? 'opacity-50' : ''}`}
              >
                {c.label} <span className="tabular-nums">({c.n})</span>
              </button>
            ))}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Reto de {data.config.commitmentDays} días: lo completaron <strong>{data.resumen.califican}</strong>, aún no{' '}
            <strong>{data.resumen.noCalifican}</strong>. La meta es {data.config.goal} postulaciones a empresas distintas, más perfil y CV.
          </p>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
            {visibles.length === 0 && <li className="p-4 text-sm text-slate-500 dark:text-slate-400">Nadie en este grupo.</li>}
            {visibles.map((m) => (
              <li key={m.email} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    {m.nombre && <p className="text-sm font-semibold text-slate-800 dark:text-white">{m.nombre}</p>}
                    <p className="text-xs text-slate-500 dark:text-slate-400 break-all">{m.email}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {m.insigniaPendiente && <span className={`${tag} bg-amber-500 text-white`}>Falta darle la insignia</span>}
                    {m.casoExito && <span className={`${tag} bg-emerald-600 text-white`}>Caso de éxito</span>}
                    {m.acelerador.candidato && <span className={`${tag} bg-[#0B4079] text-white`}>Candidato Accelerator</span>}
                    {m.prioridadRenovacion && <span className={`${tag} bg-[#C89B3C] text-[#08131F]`}>Renovación urgente</span>}
                    {m.porVencer && !m.prioridadRenovacion && (
                      <span className={`${tag} bg-amber-100 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300`}>Por vencer</span>
                    )}
                    {m.sinArrancar && <span className={neutralTag}>Sin arrancar</span>}
                    {m.estancado && <span className={neutralTag}>Estancado</span>}
                    <span className={`${tag} ${ESTADOS[m.estado].badge}`}>{ESTADOS[m.estado].label}</span>
                  </div>
                </div>

                <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">Última visita</dt>
                    <dd className="font-medium text-slate-700 dark:text-slate-200">{visita(m)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">Postulaciones (30 días)</dt>
                    <dd className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                      {m.postulaciones30} de {data.config.goal}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">Vence</dt>
                    <dd className="font-medium text-slate-700 dark:text-slate-200">{vence(m)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">Pasos del Mapa</dt>
                    <dd className="font-medium text-slate-700 dark:text-slate-200">{`Pasaporte ${m.pasos?.passport ? '✓' : '—'} · DS-160 ${m.pasos?.ds160 ? '✓' : '—'}`}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 dark:text-slate-500">Reto de 30 días</dt>
                    <dd className="font-medium text-slate-700 dark:text-slate-200">{compromiso(m, data.config.commitmentDays)}</dd>
                  </div>
                </dl>

                {m.acelerador.candidato && (
                  <ul className="text-xs text-blue-900 dark:text-blue-200 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 rounded-lg px-3 py-2 space-y-0.5 list-disc list-inside">
                    {m.acelerador.motivos.map((motivo) => (
                      <li key={motivo}>{motivo}</li>
                    ))}
                  </ul>
                )}

                {(m.insigniaPendiente || m.insigniaEl) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg px-3 py-2">
                    <p className="text-amber-900 dark:text-amber-200">
                      {m.insigniaEl
                        ? `Insignia del Reto dada el ${new Date(m.insigniaEl).toLocaleDateString('es')}.`
                        : 'Completó el Reto de 30 días: dale la insignia en Skool y márcala aquí.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => guardarInsignia(m.email, !!m.insigniaEl)}
                      disabled={guardando}
                      className="font-semibold text-[#0B4079] dark:text-[#C89B3C] hover:underline disabled:opacity-50"
                    >
                      {m.insigniaEl ? 'Deshacer' : 'Ya le di la insignia'}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {editando === m.email ? (
                    <form
                      className="flex flex-1 flex-wrap items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        guardarContacto(m.email)
                      }}
                    >
                      <label className="sr-only" htmlFor={`canal-${m.email}`}>
                        Canal del contacto
                      </label>
                      <select
                        id={`canal-${m.email}`}
                        value={canal}
                        onChange={(e) => setCanal(e.target.value)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#C89B3C]/30"
                      >
                        {CANALES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <label className="sr-only" htmlFor={`nota-${m.email}`}>
                        Nota del contacto
                      </label>
                      <input
                        id={`nota-${m.email}`}
                        type="text"
                        value={nota}
                        onChange={(e) => setNota(e.target.value)}
                        maxLength={500}
                        placeholder="Nota opcional: cómo y qué hablaron"
                        className="flex-1 min-w-[12rem] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#C89B3C]/30"
                      />
                      <button
                        type="submit"
                        disabled={guardando}
                        className="flex items-center gap-1 rounded-lg bg-[#0B4079] hover:bg-[#08305c] disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5"
                      >
                        {guardando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditando(null)
                          setNota('')
                        }}
                        className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:underline"
                      >
                        Cancelar
                      </button>
                    </form>
                  ) : (
                    <>
                      <p className="text-xs text-slate-500 dark:text-slate-400 min-w-0">
                        <span className="font-semibold text-slate-600 dark:text-slate-300">{contacto(m)}</span>
                        {m.nota ? `: ${m.nota}` : ''}
                      </p>
                      <div className="flex items-center gap-3 shrink-0">
                        {m.contactadoEl && (
                          <button
                            type="button"
                            onClick={() => guardarContacto(m.email, true)}
                            disabled={guardando}
                            className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:underline disabled:opacity-50"
                          >
                            Deshacer
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditando(m.email)
                            setNota('')
                          }}
                          className="text-xs font-semibold text-[#0B4079] dark:text-[#C89B3C] hover:underline"
                        >
                          {m.contactadoEl ? 'Volver a marcar' : 'Marcar contactado'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            La última visita viene de la app; si aún no hay, del último inicio de sesión. Las postulaciones cuentan empresas distintas que
            salieron de &quot;guardadas&quot;; el historial empezó el 7 de octubre de 2026, así que antes de esa fecha es aproximado. Quien postula
            por correo sin registrarlo en el CRM no se refleja aquí. Tras marcar un contacto, la persona deja de salir como pendiente durante{' '}
            {data.config.contactCooldownDays} días.
          </p>
        </>
      )}
    </section>
  )
}
