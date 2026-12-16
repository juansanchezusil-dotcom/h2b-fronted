'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react'
import LogoMark from '@/components/LogoMark'
import { buildMap } from '@/lib/h2bMap'
import { errorMessage } from '@/lib/errors'

// Mapa H2B público: sin cuenta. Cinco preguntas, el correo (con consentimiento) y el mapa en pantalla.
// Usa la misma lógica que Mi Mapa de los miembros (lib/h2bMap.ts), solo que sin CRM ni datos guardados.
const BACKEND = 'https://h2b-backend-three.vercel.app'
// El dashboard de la masterclass vive en el dominio de la app (este dominio solo sirve el Mapa)
const DASHBOARD_URL = 'https://app.juanteavisa.com/masterclass.html'
const VIDEO_URL = 'https://www.youtube.com/live/y4xJkCegXjE'
const SEASONAL_URL = 'https://seasonaljobs.dol.gov'
const PLAN_KEY = 'jta-mapa-plan-v1'
// El Mapa se activa el día de la masterclass. Antes, la página solo invita a reservar el lugar.
const ACTIVATION = Date.parse('2026-11-25T19:00:00-05:00')
const MASTERCLASS_URL = 'https://juanteavisa.com/masterclass-h2b/'
// juanteavisa.com/pro lleva a la página para unirse (hoy, Skool); si cambia el destino, no hay que tocar el código
const SKOOL_URL = 'https://juanteavisa.com/pro'
const DONE_KEY = 'jta-mapa-respuestas-v1'

type Experience = 'directa' | 'parecida' | 'informal' | 'ninguna' | ''
type YesNo = 'si' | 'no' | 'no_se' | ''

interface Answers {
  role: string
  experience: Experience
  english: '' | 'Básico' | 'Intermedio' | 'Avanzado'
  hasCv: YesNo
  passport: YesNo
}

const EMPTY: Answers = { role: '', experience: '', english: '', hasCv: '', passport: '' }

const ROLE_CHIPS = ['Housekeeper', 'Cocina', 'Construcción', 'Jardinería (Landscaping)', 'Front desk', 'Mesero', 'Lavaplatos', 'Conductor']

const QUESTIONS: { key: keyof Answers; title: string; hint?: string }[] = [
  { key: 'role', title: '¿A qué puesto o industria quieres postular?', hint: 'Elige uno o escribe el tuyo.' },
  { key: 'experience', title: '¿Tienes experiencia en ese tipo de trabajo?' },
  { key: 'english', title: '¿Cómo está tu inglés?', hint: 'Sé honesto: esto ayuda a darte un mejor mapa.' },
  { key: 'hasCv', title: '¿Ya tienes un CV en inglés?' },
  { key: 'passport', title: '¿Tu pasaporte está vigente?', hint: 'Idealmente con 6 meses o más de vigencia.' },
]

const OPTIONS: Partial<Record<keyof Answers, { value: string; label: string }[]>> = {
  experience: [
    { value: 'directa', label: 'Sí, he trabajado en ese puesto' },
    { value: 'parecida', label: 'En algo parecido' },
    { value: 'informal', label: 'Ayudé a familiares o hice trabajos informales' },
    { value: 'ninguna', label: 'Todavía no' },
  ],
  english: [
    { value: 'Básico', label: 'Básico' },
    { value: 'Intermedio', label: 'Intermedio' },
    { value: 'Avanzado', label: 'Avanzado o fluido' },
  ],
  hasCv: [
    { value: 'si', label: 'Sí' },
    { value: 'no', label: 'No' },
  ],
  passport: [
    { value: 'si', label: 'Sí' },
    { value: 'no', label: 'No' },
    { value: 'no_se', label: 'No estoy seguro' },
  ],
}

const ROUTE_BY_EXPERIENCE = { directa: 'A', parecida: 'B', informal: 'C', ninguna: '', '': '' } as const

const card = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm'
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-[#C89B3C] hover:bg-[#b08833] disabled:opacity-50 text-[#08131F] font-bold text-sm px-5 py-3 transition'

export default function MapaPublico() {
  const [step, setStep] = useState(0) // 0-4 preguntas, 5 correo, 6 mapa
  const [a, setA] = useState<Answers>(EMPTY)
  const [email, setEmail] = useState('')
  const [nombre, setNombre] = useState('')
  const [consent, setConsent] = useState(false)
  const [website, setWebsite] = useState('') // campo trampa para programas
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 'loading' evita un parpadeo del aviso: el estado se decide en el navegador, con la fecha de hoy.
  // Con ?preview=1 se puede ver el cuestionario antes de la fecha (para revisarlo).
  const [gate, setGate] = useState<'loading' | 'closed' | 'open'>('loading')
  // Recuperar el mapa con el correo (para quien cambia de navegador o de celular)
  const [recoverOpen, setRecoverOpen] = useState(false)
  const [recoverEmail, setRecoverEmail] = useState('')
  const [recoverMsg, setRecoverMsg] = useState<string | null>(null)
  const [recovering, setRecovering] = useState(false)
  // Navegadores dentro de otras apps (Instagram, Facebook...) borran lo guardado al cerrarse
  const [inApp, setInApp] = useState(false)
  // Casillas del plan que la persona marca; se recuerdan en su navegador
  const [plan, setPlan] = useState<Record<string, boolean>>({})
  // Hora de apertura para contar días (leer el reloj dentro del cálculo daría números distintos en cada dibujo)
  const [openedAt] = useState(() => Date.now())

  useEffect(() => {
    const preview = new URLSearchParams(window.location.search).get('preview') === '1'
    // Solo se puede leer en el navegador, después de hidratar (en el servidor no existe)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGate(preview || Date.now() >= ACTIVATION ? 'open' : 'closed')
  }, [])

  useEffect(() => {
    // Solo se puede leer en el navegador, después de hidratar (en el servidor no existe)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInApp(/Instagram|FBAN|FBAV|FB_IAB|Snapchat|TikTok|MicroMessenger|Line\//i.test(navigator.userAgent))
    // Llegó desde el enlace del correo: se recuperan sus respuestas y se muestra su mapa
    const token = new URLSearchParams(window.location.search).get('r')
    if (token) {
      fetch(`${BACKEND}/api/mapa/respuestas?t=${encodeURIComponent(token)}`)
        .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
        .then(({ ok, d }) => {
          if (ok && d.answers?.role) {
            setA({ ...EMPTY, ...d.answers })
            setStep(6)
            try {
              window.localStorage.setItem(DONE_KEY, JSON.stringify({ answers: d.answers }))
            } catch {
              // idem
            }
          } else {
            setRecoverOpen(true)
            setRecoverMsg(d.error || 'El enlace venció. Pide uno nuevo con tu correo.')
          }
          window.history.replaceState(null, '', window.location.pathname)
        })
        .catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PLAN_KEY)
      // localStorage solo se puede leer en el navegador, después de hidratar (en el servidor no existe)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setPlan(JSON.parse(raw))
      const done = window.localStorage.getItem(DONE_KEY)
      if (done) {
        const parsed = JSON.parse(done)
        if (parsed?.answers?.role) {
          setA({ ...EMPTY, ...parsed.answers })
          setStep(6)
        }
      }
    } catch {
      // Sin almacenamiento: el avance dura solo esta visita
    }
  }, [])

  const togglePlan = (id: string) => {
    setPlan((prev) => {
      const next = { ...prev, [id]: !prev[id] }
      try {
        window.localStorage.setItem(PLAN_KEY, JSON.stringify(next))
      } catch {
        // idem
      }
      return next
    })
  }

  const recover = async (e: React.FormEvent) => {
    e.preventDefault()
    setRecovering(true)
    setRecoverMsg(null)
    try {
      const res = await fetch(`${BACKEND}/api/mapa/recuperar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: recoverEmail }),
      })
      const data = await res.json().catch(() => ({}))
      setRecoverMsg(res.ok ? 'Si ese correo está registrado, te enviamos un enlace. Revisa también la carpeta de spam.' : data.error || 'No pudimos enviar el enlace.')
    } catch {
      setRecoverMsg('No pudimos enviar el enlace. Intenta de nuevo.')
    } finally {
      setRecovering(false)
    }
  }

  const restart = () => {
    try {
      window.localStorage.removeItem(DONE_KEY)
    } catch {
      // idem
    }
    setA(EMPTY)
    setStep(0)
    setEmail('')
    setNombre('')
    setConsent(false)
    setError(null)
  }

  const map = useMemo(
    () =>
      buildMap({
        profile: {
          targetRole: a.role,
          industry: a.role,
          englishLevel: a.english,
          country: '',
          cvRoute: ROUTE_BY_EXPERIENCE[a.experience] as '' | 'A' | 'B' | 'C',
          perfilCompletado: !!a.role,
        },
        hasCv: a.hasCv === 'si',
        crm: [],
        steps: { passport: a.passport === 'si', ds160: false },
        manualPlan: plan,
        // Sin cuenta, el plan empieza hoy si ya tiene su CV; si no, empieza cuando lo haga
        retoInicio: a.hasCv === 'si' && a.role ? openedAt : null,
        dia: null,
        applied30: 0,
        now: openedAt,
      }),
    [a, plan, openedAt]
  )

  // Antes del 25-nov se muestra solo una parte del mapa; el plan completo y el dashboard se abren con la masterclass
  const full = gate === 'open'
  const visibleSteps = [a.hasCv !== 'si' ? 'cv' : '', a.passport !== 'si' ? 'pasaporte' : '', 'ofertas'].filter(Boolean)
  const show = (key: string) => visibleSteps.includes(key) && (full || visibleSteps[0] === key)

  const q = QUESTIONS[step]
  const answered = step < QUESTIONS.length && !!a[q.key]

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!consent) {
      setError('Marca la casilla para poder enviarte tu mapa.')
      return
    }
    setSending(true)
    try {
      const res = await fetch(`${BACKEND}/api/mapa/lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, nombre, consent, website, answers: a, stage: map.currentStage }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No pudimos guardar tu correo. Intenta de nuevo.')
      try {
        window.localStorage.setItem(DONE_KEY, JSON.stringify({ answers: a }))
      } catch {
        // idem
      }
      setStep(6)
    } catch (err) {
      setError(errorMessage(err, 'No pudimos guardar tu correo. Intenta de nuevo.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <main className="min-h-dvh bg-gray-50 dark:bg-slate-950 px-4 py-8">
      <div className="mx-auto w-full max-w-xl space-y-5">
        <header className="flex items-center gap-3">
          <LogoMark size={44} decorative className="rounded-xl" />
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#08131F] dark:text-white">Juan Te Avisa</p>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Mi Mapa H2B Personal</h1>
          </div>
        </header>

        {step < 5 && (
          <section className={`${card} space-y-4`} aria-live="polite">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{`Pregunta ${step + 1} de 5`}</p>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{q.title}</h2>
            {q.hint && <p className="text-xs text-slate-500 dark:text-slate-400">{q.hint}</p>}

            {q.key === 'role' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {ROLE_CHIPS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setA({ ...a, role: c })}
                      aria-pressed={a.role === c}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        a.role === c
                          ? 'border-[#C89B3C] bg-amber-50 dark:bg-amber-500/10 text-[#08131F] dark:text-amber-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={80}
                  value={a.role}
                  onChange={(e) => setA({ ...a, role: e.target.value })}
                  placeholder="O escribe tu puesto"
                  aria-label="Puesto o industria"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#C89B3C]/30"
                />
              </div>
            ) : (
              <div className="grid gap-2" role="group" aria-label={q.title}>
                {(OPTIONS[q.key] || []).map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={a[q.key] === o.value}
                    onClick={() => setA({ ...a, [q.key]: o.value } as Answers)}
                    className={`rounded-xl border px-4 py-3 text-left text-sm font-semibold transition ${
                      a[q.key] === o.value
                        ? 'border-[#C89B3C] bg-amber-50 dark:bg-amber-500/10 text-[#08131F] dark:text-amber-300'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}

            {step === 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                {!recoverOpen ? (
                  <button type="button" onClick={() => setRecoverOpen(true)} className="text-xs font-semibold text-[#0B4079] dark:text-[#C89B3C] underline">
                    ¿Ya hiciste tu mapa? Recupéralo con tu correo
                  </button>
                ) : (
                  <form onSubmit={recover} className="space-y-2">
                    <label htmlFor="recover-email" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Escribe el correo con el que lo hiciste y te enviamos un enlace
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="recover-email"
                        type="email"
                        required
                        value={recoverEmail}
                        onChange={(e) => setRecoverEmail(e.target.value)}
                        placeholder="tucorreo@ejemplo.com"
                        autoComplete="email"
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white px-3 py-2 text-base"
                      />
                      <button type="submit" disabled={recovering} className="rounded-lg bg-[#0B4079] hover:bg-[#08305c] disabled:opacity-50 text-white text-xs font-bold px-3 py-2">
                        {recovering ? '...' : 'Enviar'}
                      </button>
                    </div>
                  </form>
                )}
                {recoverMsg && <p role="status" className="text-xs text-slate-600 dark:text-slate-300">{recoverMsg}</p>}
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setStep(Math.max(0, step - 1))}
                disabled={step === 0}
                className="inline-flex items-center gap-1 min-h-11 px-2 -ml-2 text-sm font-semibold text-slate-500 dark:text-slate-400 disabled:opacity-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Atrás
              </button>
              <button type="button" onClick={() => setStep(step + 1)} disabled={!answered || (q.key === 'role' && !a.role.trim())} className={primaryBtn}>
                {step === 4 ? 'Ver mi mapa' : 'Siguiente'} <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}

        {step === 5 && (
          <form onSubmit={submit} className={`${card} space-y-4`}>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Tu mapa está listo</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Déjame tu correo para mostrártelo y para escribirte cuando haya algo útil para tu búsqueda, como la masterclass.
            </p>
            <input
              type="text"
              maxLength={80}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Tu nombre (opcional)"
              aria-label="Tu nombre"
              autoComplete="given-name"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#C89B3C]/30"
            />
            <input
              type="email"
              required
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tucorreo@ejemplo.com"
              aria-label="Tu correo"
              autoComplete="email"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#C89B3C]/30"
            />
            {/* Campo trampa: oculto para las personas */}
            <div className="hidden" aria-hidden="true">
              <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>
            <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#C89B3C]" />
              <span>
                Acepto que Juan Te Avisa me escriba a este correo sobre mi mapa y sobre la masterclass. Puedo pedir que dejen de escribirme cuando quiera.
                Más información en la{' '}
                <a href="/privacidad" target="_blank" rel="noopener noreferrer" className="underline">
                  política de privacidad
                </a>
                .
              </span>
            </label>
            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-lg px-3 py-2">{error}</p>
            )}
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => setStep(4)} className="inline-flex items-center gap-1 min-h-11 px-2 -ml-2 text-sm font-semibold text-slate-500 dark:text-slate-400">
                <ArrowLeft className="w-3.5 h-3.5" /> Atrás
              </button>
              <button type="submit" disabled={sending} className={primaryBtn}>
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Ver mi mapa
              </button>
            </div>
          </form>
        )}

        {step === 6 && (
          <div className="space-y-5">
            {inApp && (
              <p className="text-xs text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl px-3.5 py-3">
                Estás en el navegador de otra app: tu avance puede no guardarse. Abre esta página en Chrome o Safari para conservarlo.
              </p>
            )}
            <section className={`${card} space-y-3`}>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">{map.headline}</h2>
              <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-5" aria-label="Tus 5 etapas">
                {map.stages.map((s, i) => (
                  <li
                    key={s.id}
                    className={`rounded-lg px-1 py-2 text-center text-xs sm:text-[11px] font-bold ${
                      s.state === 'current'
                        ? 'bg-[#C89B3C] text-[#08131F]'
                        : s.state === 'done'
                        ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span className="block text-sm">{s.state === 'done' ? '✓' : i + 1}</span>
                    {s.label}
                  </li>
                ))}
              </ol>
              {map.route && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  <strong className="text-slate-800 dark:text-slate-100">{map.route.label}.</strong> {map.route.explanation}
                </p>
              )}
              {map.englishNote && (
                <p className="text-xs text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl px-3.5 py-3">{map.englishNote}</p>
              )}
            </section>

            <section className={`${card} space-y-3`}>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Tus próximos pasos</h2>
              <ul className="space-y-3">
                {show('cv') && (
                  <li className="flex gap-3">
                    <Check className="w-4 h-4 mt-0.5 shrink-0 text-[#C89B3C]" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">Arma tu CV en formato americano</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Una sola hoja, sin foto ni edad, con las tareas que de verdad hiciste.</p>
                      <a href={VIDEO_URL} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-[#0B4079] dark:text-[#C89B3C] underline">
                        Ver el video: cómo armar tu CV
                      </a>
                    </div>
                  </li>
                )}
                {show('pasaporte') && (
                  <li className="flex gap-3">
                    <Check className="w-4 h-4 mt-0.5 shrink-0 text-[#C89B3C]" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">Revisa la vigencia de tu pasaporte</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Idealmente con 6 meses o más a partir del inicio de la temporada.</p>
                    </div>
                  </li>
                )}
                {show('ofertas') && (
                <li className="flex gap-3">
                  <Check className="w-4 h-4 mt-0.5 shrink-0 text-[#C89B3C]" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Busca ofertas oficiales y verifícalas</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Empieza en SeasonalJobs, del Departamento de Trabajo. Revisa cada oferta antes de postular: que el correo use el dominio de la empresa, que no pidan dinero y que todo esté por escrito.</p>
                    <a href={SEASONAL_URL} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-[#0B4079] dark:text-[#C89B3C] underline">
                      Abrir SeasonalJobs
                    </a>
                  </div>
                </li>
                )}
              </ul>
            </section>

            {full && (
<section className={`${card} space-y-3`}>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Tu plan de 3 semanas</h2>
              {map.reto.antes && (
                <p role="status" className="rounded-lg border border-[#C89B3C]/40 bg-[#C89B3C]/10 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Tu Reto de 30 días empieza cuando termines tu perfil y tu CV en inglés. Hazlos primero y sigue con la semana 1.
                </p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {`Tu primera meta: mínimo 10 empresas distintas, ya verificadas. Para ${map.goal.label} puedes ir por más: unas ${map.goal.perWeek} por semana. Marca cada paso cuando lo termines.`}
              </p>
              <div className="space-y-3">
                {map.plan.map((w) => (
                  <div key={w.week} className={`rounded-xl border p-3 ${w.current ? 'border-[#C89B3C]' : 'border-slate-200 dark:border-slate-800'}`}>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{`Semana ${w.week}${w.dates ? ` · ${w.dates}` : ''}: ${w.title}`}</p>
                    <ul className="mt-2 space-y-2">
                      {w.items.map((it) => (
                        <li key={it.id} className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            id={`mapa-${it.id}`}
                            checked={it.done}
                            disabled={it.auto && it.done && !plan[it.id]}
                            onChange={() => togglePlan(it.id)}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-[#C89B3C]"
                          />
                          <label htmlFor={`mapa-${it.id}`} className={it.done ? 'line-through text-slate-400 dark:text-slate-500' : ''}>
                            {it.label}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
)}

            {!full && (
              <section className={`${card} space-y-3`}>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Tu plan completo y tu dashboard</h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Se activan en la masterclass del 25 de noviembre. Ahí armamos juntos tu plan de 3 semanas y tu dashboard para guardar ofertas, empresas y agencias. Reserva tu lugar para recibirlos ese día.
                </p>
                <a href={MASTERCLASS_URL} target="_blank" rel="noopener noreferrer" className={primaryBtn}>
                  Reservar mi lugar <ArrowRight className="w-4 h-4" />
                </a>
                <div>
                  <button type="button" onClick={restart} className="text-xs font-semibold text-slate-500 dark:text-slate-400 underline">
                    Volver a empezar
                  </button>
                </div>
              </section>
            )}
            {full && (
<section className={`${card} space-y-3`}>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Sigue desde tu dashboard</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Guarda las ofertas que encuentres, las empresas que verifiques y las agencias del listado del DOL, y marca el seguimiento a los 7, 14 y 21 días.
              </p>
              <a href={DASHBOARD_URL} target="_blank" rel="noopener noreferrer" className={primaryBtn}>
                Abrir mi dashboard <ArrowRight className="w-4 h-4" />
              </a>
              <div>
                <button type="button" onClick={restart} className="text-xs font-semibold text-slate-500 dark:text-slate-400 underline">
                  Volver a empezar
                </button>
              </div>
            </section>
)}

            <section className={`${card} space-y-3`}>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Lleva tu búsqueda a la app completa</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                En la comunidad de Juan Te Avisa en Skool tienes la app completa: las empresas con historial, las ofertas actualizadas, tu Mapa personal, el Reto de 30 días y un CRM para llevar tus postulaciones con el seguimiento a los 7, 14 y 21 días.
              </p>
              <a href={SKOOL_URL} target="_blank" rel="noopener noreferrer" className={primaryBtn}>
                Unirme a la comunidad <ArrowRight className="w-4 h-4" />
              </a>
            </section>

            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Este mapa organiza tu búsqueda con lo que respondiste. No garantiza visa, patrocinio, entrevistas ni contratación: eso depende de cada empresa. Juan Te Avisa no es agencia ni despacho de abogados.
            </p>
          </div>
        )}
      </div>
    </main>
  )
}
