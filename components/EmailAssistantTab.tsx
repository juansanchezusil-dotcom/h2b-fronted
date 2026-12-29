'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Mail, Copy, ExternalLink, Sparkles, Check, Loader2, FileText } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { aiFetch } from '@/lib/aiFetch';
import { errorMessage } from '@/lib/errors';
import { mailtoHref } from '@/lib/mailto';
import { fetchJobDuties } from '@/lib/jobDuties';
import { cvTextOf, hasCvText, skillsOf, slotForJob, type CvSlot, type RouteProfileRow } from '@/lib/cvSlots';

interface SavedOffer {
  company: string;
  role: string;
  state?: string;
  status?: string;
}

interface EmailAssistantProps {
  userId: string;
  initialJobTitle?: string;
  initialCompanyName?: string;
  initialContactEmail?: string;
  initialLocation?: string;
  // Qué correo abrir primero (por ejemplo, el seguimiento del día 14 desde una tarjeta del CRM)
  initialEmailType?: 'initial' | 'followup_7d' | 'followup_14d';
  // Ofertas ya guardadas en el CRM, para elegir en vez de escribir a mano
  // (solo tiene sentido cuando se abre el redactor "en blanco", sin una
  // oferta específica ya precargada).
  savedOffers?: SavedOffer[];
  // Pasa la postulación a "Entrevista" en el CRM (detiene los seguimientos de los días 7 y 14)
  onMoveToInterview?: (company: string, role: string) => Promise<boolean> | boolean | void;
  // Se llama cuando la persona confirma que ya envió un seguimiento, para que el CRM lo registre
  onFollowupSent?: (company: string, role: string, type: 'followup_7d' | 'followup_14d') => Promise<boolean> | boolean | void;
  // Se llama al abrir el correo inicial en Gmail o en la app de correo, para pasar la tarjeta guardada a Postulado
  onInitialSent?: (company: string, role: string) => void;
  // Se llama cuando falta el CV, para que quien lo use abra el constructor de CV
  onOpenCvBuilder?: (slot?: CvSlot) => void;
}

type EmailType = 'initial' | 'followup_7d' | 'followup_14d' | 'reply';

// El CRM no guarda el correo del reclutador ni las funciones; se buscan en el catálogo por empresa y puesto.
async function lookupOffer(company: string, role: string): Promise<{ email: string; duties: string }> {
  const [{ data }, duties] = await Promise.all([
    supabase
      .from('jobs')
      .select('email_to_apply')
      .eq('employer_name', company)
      .eq('title', role)
      .not('email_to_apply', 'is', null)
      .limit(1)
      .maybeSingle(),
    fetchJobDuties(company, role),
  ]);
  return { email: data?.email_to_apply ? String(data.email_to_apply).trim() : '', duties };
}
type Lang = 'en' | 'es';

interface GeneratedEmail {
  subject_en: string;
  body_en: string;
  subject_es: string;
  body_es: string;
  nota_es?: string;
  faltan_datos_es?: string[];
  es_invitacion_entrevista?: boolean;
}

interface CandidateData {
  fullName: string;
  baseCvText: string;
  skills: string[];
  englishLevel: string;
}

export function EmailAssistantTab({
  userId,
  initialJobTitle = '',
  initialCompanyName = '',
  initialContactEmail = '',
  initialLocation = '',
  initialEmailType = 'initial',
  savedOffers = [],
  onOpenCvBuilder,
  onFollowupSent,
  onMoveToInterview,
  onInitialSent,
}: EmailAssistantProps) {
  const [movedToInterview, setMovedToInterview] = useState(false);
  const [followupDone, setFollowupDone] = useState<Record<string, boolean>>({});
  const [emailType, setEmailType] = useState<EmailType>(initialEmailType);
  // Mensaje que la empresa le escribió (solo para el tipo "responder")
  const [employerMessage, setEmployerMessage] = useState('');
  // Disponibilidad real que la persona le da a la empresa (solo para responder invitaciones)
  const [availability, setAvailability] = useState('');
  const [companyName, setCompanyName] = useState(initialCompanyName);
  const [jobTitle, setJobTitle] = useState(initialJobTitle);
  const [location, setLocation] = useState(initialLocation);
  const [contactEmail, setContactEmail] = useState(initialContactEmail);
  // Funciones de la oferta elegida: el correo las usa para escoger qué parte real de la experiencia mencionar
  const [jobDuties, setJobDuties] = useState('');
  // Nombre de la persona que recibe el correo (opcional). Con nombre, el saludo es "Dear Nombre,"; sin él, "Dear Hiring Manager,"
  const [contactName, setContactName] = useState('');
  // Para ignorar la respuesta de una búsqueda vieja si la persona elige otra oferta antes de que llegue
  const pickSeq = useRef(0);
  const [selectedOfferIdx, setSelectedOfferIdx] = useState<string>('-1');
  // Abierto desde una tarjeta del CRM: busca primero las funciones y el correo de la oferta, para que el
  // correo salga igual que el de "Postular" desde la oferta (el mismo pedido, con los mismos datos).
  const [prefilling, setPrefilling] = useState(!!(initialCompanyName && initialJobTitle));
  useEffect(() => {
    if (!initialCompanyName || !initialJobTitle) return;
    let alive = true;
    lookupOffer(initialCompanyName, initialJobTitle)
      .then(({ email, duties }) => {
        if (!alive) return;
        if (email && !initialContactEmail) setContactEmail(email);
        setJobDuties(duties);
      })
      .catch(() => {})
      .finally(() => alive && setPrefilling(false));
    return () => {
      alive = false;
    };
  }, [initialCompanyName, initialJobTitle, initialContactEmail]);

  const handlePickOffer = async (value: string) => {
    setSelectedOfferIdx(value);
    const idx = Number(value);
    if (idx < 0) return;
    const offer = savedOffers[idx];
    if (!offer) return;
    const seq = ++pickSeq.current;
    // Se esperan ANTES de cambiar empresa y puesto: al cambiarlos el correo se genera solo y debe nacer con las funciones.
    const { email, duties } = await lookupOffer(offer.company, offer.role);
    if (seq !== pickSeq.current) return; // eligió otra oferta mientras tanto
    // Datos de la oferta anterior no deben quedar
    setContactName('');
    setContactEmail(email);
    setJobDuties(duties);
    setLocation(offer.state || '');
    // Los correos ya generados eran de la oferta anterior: se descartan para que se redacten con la nueva
    setEmails({});
    setCompanyName(offer.company);
    setJobTitle(offer.role);
  };
  const [copied, setCopied] = useState(false);
  const [lang, setLang] = useState<Lang>('en');

  const [candidate, setCandidate] = useState<CandidateData | null>(null);
  // Lo guardado de las dos rutas: el correo usa el CV de la ruta de la oferta
  const [cvRow, setCvRow] = useState<RouteProfileRow | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Un correo generado por cada tipo, para no volver a llamar a la IA al solo cambiar de pestaña
  const [emails, setEmails] = useState<Partial<Record<EmailType, GeneratedEmail>>>({});

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('profiles')
        .select('full_name, base_cv_text, skills, english_level, nivel_ingles, target_role, industry, experiencia_industria, experiencia_industria_b, cv_b')
        .eq('id', userId)
        .maybeSingle();
      setCvRow(data);
      setCandidate({
        fullName: data?.full_name || '',
        baseCvText: data?.base_cv_text || '',
        skills: data?.skills || [],
        englishLevel: data?.english_level || data?.nivel_ingles || '',
      });
      setLoadingProfile(false);
    })();
  }, [userId]);

  // CV de la ruta de esta oferta. Si la oferta es de la Ruta B y aún no hay CV de esa ruta, se usa el de la A
  // y se avisa (arriba del correo) que conviene hacer el de la B.
  const jobSlot: CvSlot = slotForJob(jobTitle, cvRow);
  const useB = jobSlot === 'B' && hasCvText(cvTextOf(cvRow, 'B'));
  const missingB = jobSlot === 'B' && !useB && hasCvText(cvTextOf(cvRow, 'A'));
  const cvText = useB ? cvTextOf(cvRow, 'B') : candidate?.baseCvText || '';
  const cvSkills = useB ? skillsOf(cvRow, 'B') : candidate?.skills || [];
  const hasCv = hasCvText(cvText);
  const current = emails[emailType];

  const generate = async (type: EmailType) => {
    if (!candidate || !hasCv) return;
    setLoading(true);
    setError(null);
    try {
      const res = await aiFetch('/api/email/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailType: type,
          jobTitle: jobTitle || 'the H-2B position',
          companyName: companyName || 'your company',
          location,
          jobDuties,
          contactName: contactName.trim(),
          candidateName: candidate.fullName || '[Tu nombre]',
          baseCvText: cvText,
          skills: cvSkills,
          englishLevel: candidate.englishLevel,
          ...(type === 'reply' ? { employerMessage, availability } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo generar el correo.');
      setEmails((prev) => ({ ...prev, [type]: data }));
    } catch (err) {
      setError(errorMessage(err, 'No se pudo generar el correo. Intenta de nuevo.'));
    } finally {
      setLoading(false);
    }
  };

  // Genera el correo del tipo activo si aún no existe (o cambiaron empresa/puesto)
  useEffect(() => {
    // La respuesta a la empresa no se genera sola: hace falta pegar primero su mensaje.
    // Generar es la reacción buscada al cambiar de tipo de correo, empresa o puesto
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (hasCv && !prefilling && !current && !loading && emailType !== 'reply') generate(emailType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailType, hasCv, companyName, jobTitle, location, prefilling]);

  // Un seguimiento no corresponde cuando la empresa ya respondió o hubo un avance
  const pickedStatus = Number(selectedOfferIdx) >= 0 ? savedOffers[Number(selectedOfferIdx)]?.status : undefined;
  const followupNotNeeded = emailType !== 'initial' && emailType !== 'reply' && !!pickedStatus && ['entrevista', 'aceptado', 'rechazada'].includes(pickedStatus);

  const subject = lang === 'en' ? current?.subject_en : current?.subject_es;
  const body = lang === 'en' ? current?.body_en : current?.body_es;

  const handleCopy = async () => {
    if (!body) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(body);
      ok = true;
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = body;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      ok = document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    if (!ok) {
      window.prompt('Copia el correo manualmente:', body);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const notifyInitialSent = () => {
    if (emailType === 'initial' && companyName && jobTitle) onInitialSent?.(companyName, jobTitle);
  };

  const handleMailto = () => {
    if (!subject || !body) return;
    notifyInitialSent();
    window.location.href = mailtoHref(contactEmail, { subject, body });
  };

  const handleOpenWebmail = (provider: 'gmail' | 'outlook') => {
    if (!subject || !body) return;
    notifyInitialSent();
    const url =
      provider === 'gmail'
        ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(contactEmail)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
        : `https://outlook.live.com/mail/0/deeplink/compose?to=${encodeURIComponent(contactEmail)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.open(url, '_blank');
  };

  const emailTypeOptions = useMemo(
    () => [
      { id: 'initial' as const, label: 'Contacto Inicial / Postulación' },
      { id: 'followup_7d' as const, label: 'Primer Seguimiento (7 días)' },
      { id: 'followup_14d' as const, label: 'Último Seguimiento (14 días)' },
      { id: 'reply' as const, label: 'Responder a un mensaje de la empresa' },
    ],
    []
  );

  if (loadingProfile) {
    return (
      <div className="max-w-4xl mx-auto p-6 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando tu perfil...
      </div>
    );
  }

  if (!hasCv) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <FileText className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Completa tu CV primero</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            El redactor de correos usa tu experiencia real para escribir un correo personalizado y creíble, en vez
            de una plantilla genérica. Cuéntanos tu experiencia una vez y la usaremos aquí y en tu CV.
          </p>
          <button
            onClick={() => onOpenCvBuilder?.()}
            className="bg-[#0B4079] hover:bg-[#08305c] text-white font-bold text-sm px-5 py-2.5 rounded-xl transition-all"
          >
            Completar mi CV
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex items-center space-x-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="p-2.5 bg-blue-100 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded-xl">
          <Sparkles className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-800 dark:text-white">Asistente de Correo IA</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Genera correos personalizados con tu experiencia real, listos para enviar.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="space-y-4 bg-slate-50 dark:bg-slate-800/50 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
          <h3 className="font-semibold text-slate-700 dark:text-slate-200 text-sm">1. Tipo de Correo</h3>
          <div className="space-y-2">
            {emailTypeOptions.map((type) => (
              <button
                key={type.id}
                onClick={() => setEmailType(type.id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  emailType === type.id
                    ? 'bg-[#0B4079] text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {type.label}
              </button>
            ))}
          </div>

          {missingB && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2.5 space-y-1.5">
              <p className="text-xs text-amber-900 dark:text-amber-300">
                Esta oferta es de tu Ruta B y todavía no tienes un CV para esa ruta. Este correo usa tu CV de la Ruta A; con el de la Ruta B quedaría más preciso.
              </p>
              {onOpenCvBuilder && (
                <button type="button" onClick={() => onOpenCvBuilder('B')} className="text-xs font-bold text-amber-900 dark:text-amber-200 underline underline-offset-2">
                  Hacer mi CV de la Ruta B
                </button>
              )}
            </div>
          )}

          {emailType === 'reply' && (
            <div className="space-y-2">
              <label htmlFor="employer-message" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Pega aquí el mensaje que te escribió la empresa
              </label>
              <textarea
                id="employer-message"
                rows={6}
                value={employerMessage}
                onChange={(e) => setEmployerMessage(e.target.value)}
                maxLength={3000}
                placeholder="Hola, gracias por tu interés. ¿Podrías confirmar tu disponibilidad...?"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-white px-3 py-2 text-xs"
              />
              <label htmlFor="availability" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Si te piden fechas u horarios, escribe tu disponibilidad real
              </label>
              <textarea
                id="availability"
                rows={2}
                value={availability}
                onChange={(e) => setAvailability(e.target.value)}
                maxLength={600}
                placeholder="Ej.: martes y jueves después de las 3 p. m. (hora del Este); puedo por llamada o video"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-white px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => generate('reply')}
                disabled={loading || employerMessage.trim().length < 5}
                className="w-full rounded-lg bg-[#0B4079] hover:bg-[#08305c] disabled:opacity-50 text-white text-xs font-semibold py-2"
              >
                {loading ? 'Escribiendo...' : 'Escribir mi respuesta'}
              </button>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Si la empresa pide un dato que no está en tu CV, la respuesta lo deja entre corchetes para que lo completes tú. No se inventa nada.
              </p>
            </div>
          )}

          <hr className="border-slate-200 dark:border-slate-700 my-4" />

          <h3 className="font-semibold text-slate-700 dark:text-slate-200 text-sm">2. Datos de la Oferta</h3>
          <div className="space-y-3">
            {savedOffers.length > 0 && (
              <div>
                <label htmlFor="email-saved-offer" className="text-xs text-slate-500 dark:text-slate-400 font-medium">Elegir de tus ofertas guardadas</label>
                <select
                  id="email-saved-offer"
                  value={selectedOfferIdx}
                  onChange={(e) => handlePickOffer(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
                >
                  <option value="-1">Escribir manualmente...</option>
                  {savedOffers.map((o, i) => (
                    <option key={i} value={i}>{o.company} — {o.role}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="email-company" className="text-xs text-slate-500 dark:text-slate-400 font-medium">Empresa Patrocinadora</label>
              <input
                id="email-company"
                type="text"
                value={companyName}
                onChange={(e) => { setCompanyName(e.target.value); setJobDuties('') }}
                className="w-full mt-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 dark:text-white rounded-lg text-xs font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="email-job-title" className="text-xs text-slate-500 dark:text-slate-400 font-medium">Puesto / Vacante</label>
              <input
                id="email-job-title"
                type="text"
                value={jobTitle}
                onChange={(e) => { setJobTitle(e.target.value); setJobDuties('') }}
                className="w-full mt-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 dark:text-white rounded-lg text-xs font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="email-contact" className="text-xs text-slate-500 dark:text-slate-400 font-medium">Correo del Reclutador</label>
              <input
                id="email-contact"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full mt-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 dark:text-white rounded-lg text-xs font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="email-contact-name" className="text-xs text-slate-500 dark:text-slate-400 font-medium">Nombre del contacto (opcional)</label>
              <input
                id="email-contact-name"
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                maxLength={80}
                placeholder="Ej.: Ms. Smith. Si lo dejas vacío: Hiring Manager"
                className="w-full mt-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 dark:text-white rounded-lg text-xs font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            onClick={() => generate(emailType)}
            disabled={loading}
            className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 border border-blue-200 dark:border-blue-500/30 rounded-lg py-2 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Volver a generar
          </button>
        </div>

        <div className="md:col-span-2 space-y-4 flex flex-col justify-between">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3 flex-1">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Previsualización</span>
              <div className="flex items-center gap-3">
                {/* Toggle EN/ES: EN es lo que se recomienda enviar; ES es solo para entenderlo */}
                <div className="flex text-[11px] font-bold rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <button
                    onClick={() => setLang('en')}
                    className={`px-2.5 py-1 ${lang === 'en' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
                  >
                    EN
                  </button>
                  <button
                    onClick={() => setLang('es')}
                    className={`px-2.5 py-1 ${lang === 'es' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
                  >
                    ES
                  </button>
                </div>
                <button
                  onClick={handleCopy}
                  disabled={!body}
                  className="flex items-center space-x-1 text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium disabled:opacity-40"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? '¡Copiado!' : 'Copiar Texto'}</span>
                </button>
              </div>
            </div>

            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-lg px-3 py-2">{error}</p>
            )}

            {followupNotNeeded && (
              <p className="text-xs text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg px-3 py-2">
                Esta postulación ya tiene una respuesta o un avance en tu CRM (estado: {pickedStatus}). Antes de escribir un seguimiento, revisa si de verdad hace falta.
              </p>
            )}

            {lang === 'es' && (
              <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg px-2.5 py-1.5">
                Esta es la traducción, solo para que entiendas lo que dice. Recomendamos enviarlo en inglés (EN).
              </p>
            )}

            {(loading || prefilling) && !current ? (
              <div className="flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400 min-h-[220px]">
                <Loader2 className="w-4 h-4 animate-spin" /> Escribiendo tu correo...
              </div>
            ) : (
              <>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <strong className="text-slate-700 dark:text-slate-200">Asunto:</strong> {subject || '—'}
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl text-xs text-slate-700 dark:text-slate-300 font-mono whitespace-pre-wrap leading-relaxed border border-slate-100 dark:border-slate-700 min-h-[220px]">
                  {body || 'Genera el correo para verlo aquí.'}
                </div>
                {current?.faltan_datos_es && current.faltan_datos_es.length > 0 && (
                  <div className="text-xs text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg px-3 py-2 space-y-1">
                    <p className="font-semibold">Antes de redactar tu respuesta necesito esto:</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {current.faltan_datos_es.map((q) => (
                        <li key={q}>{q}</li>
                      ))}
                    </ul>
                    <p>Escríbelo en el campo de disponibilidad y pulsa “Escribir mi respuesta” otra vez.</p>
                  </div>
                )}
                {current?.es_invitacion_entrevista && onMoveToInterview && (
                  <div className="text-xs text-indigo-900 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 rounded-lg px-3 py-2 space-y-1.5">
                    <p>Te invitaron a una entrevista. Mueve esta postulación a “Entrevista” para detener los recordatorios de seguimiento de los días 7 y 14.</p>
                    {movedToInterview ? (
                      <p role="status" className="font-semibold">✓ Movida a Entrevista en tu CRM.</p>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await onMoveToInterview(companyName, jobTitle)
                          if (ok !== false) setMovedToInterview(true)
                        }}
                        className="font-bold underline"
                      >
                        Mover a Entrevista
                      </button>
                    )}
                  </div>
                )}
                {current?.nota_es && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg px-2.5 py-1.5">
                    {current.nota_es}
                  </p>
                )}
                {onFollowupSent && (emailType === 'followup_7d' || emailType === 'followup_14d') && body && (
                  followupDone[`${companyName}|${jobTitle}|${emailType}`] ? (
                    <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">✓ Seguimiento registrado en tu CRM.</p>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await onFollowupSent(companyName, jobTitle, emailType)
                        if (ok !== false) setFollowupDone((prev) => ({ ...prev, [`${companyName}|${jobTitle}|${emailType}`]: true }))
                      }}
                      className="w-full text-xs font-semibold border border-slate-300 dark:border-slate-700 dark:text-slate-200 rounded-xl py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Ya envié este seguimiento: registrarlo en mi CRM
                    </button>
                  )
                )}
              </>
            )}
          </div>

          <div className="bg-slate-900 text-white p-4 rounded-2xl space-y-3">
            <span className="text-xs font-medium text-slate-300 block">Abrir el mensaje en tu correo (tú lo revisas y lo envías):</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                onClick={() => handleOpenWebmail('gmail')}
                disabled={!body}
                className="flex items-center justify-center space-x-2 bg-red-600 hover:bg-red-700 text-white py-2.5 px-3 rounded-xl text-xs font-semibold transition-colors disabled:opacity-40"
              >
                <Mail className="w-4 h-4" />
                <span>Abrir Gmail</span>
              </button>

              <button
                onClick={handleMailto}
                disabled={!body}
                className="flex items-center justify-center space-x-2 bg-slate-800 hover:bg-slate-700 text-white py-2.5 px-3 rounded-xl text-xs font-semibold border border-slate-700 transition-colors disabled:opacity-40"
              >
                <ExternalLink className="w-4 h-4" />
                <span>App Predeterminada</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
