'use client';

import { useEffect, useRef, useState } from 'react';
import { X, Sparkles, Copy, Download, Loader2, Check, Send, Upload, FileText, RotateCcw, ArrowLeft, Paperclip, Mic, Square } from 'lucide-react';
import { buildCvPdf, buildLetterPdf, pdfFileName } from '@/lib/cvPdf';
import { prepareAttachment, ATTACH_ACCEPT, type Attachment } from '@/lib/readAttachment';
import { supabase } from '@/lib/supabaseClient';
import { useBackToClose } from '@/hooks/useBackToClose';
import { aiFetch } from '@/lib/aiFetch';
import { buildCvDocx, buildLetterDocx, docxFileName, downloadBlob, type BuiltCv } from '@/lib/cvDocx';
import { errorMessage } from '@/lib/errors';
import { useDictation } from '@/hooks/useDictation';
import { puestoOf, type Puesto } from '@/lib/puestos';
import type { CvBData, CvSlot } from '@/lib/cvSlots';
import { fetchJobDuties } from '@/lib/jobDuties';

interface CVBuilderModalProps {
  isOpen: boolean;
  userId: string;
  // Para qué ruta es el CV: A (la principal, por defecto) o B (la secundaria). Cada ruta guarda su propio CV.
  slot?: CvSlot;
  onClose: () => void;
  // Se llama cuando el CV queda guardado con éxito, para refrescar el estado del checklist
  onSaved?: () => void;
  // Oferta a la que se adapta el CV (null/undefined = CV general)
  job?: JobTarget | null;
  // Ofertas guardadas en el CRM, para elegir la de la carta en vez de escribirla a mano
  savedOffers?: { company: string; role: string }[];
  // Se abrió desde la tarjeta de la carta: va directo a la carta si ya hay un perfil guardado
  letterOnly?: boolean;
}

interface JobTarget {
  title: string;
  employerName: string;
  location?: string;
  duties?: string;
}

interface Requirement {
  requirement_es: string;
  status: 'MATCH' | 'TRANSFERABLE' | 'MISSING' | 'UNKNOWN';
}

interface Experience {
  id: string;
  kind: string;
  title: string;
  company: string;
  location: string;
  dates: string;
  duration: string;
  tasks: string[];
  tools: string[];
  results: string[];
}

// Mismo perfil estructurado que arma el backend durante la entrevista
interface CandidateProfile {
  fullName: string;
  city: string;
  phone: string;
  email: string;
  teams: string;
  targetRole: string;
  industry: string;
  englishLevel: string;
  route: '' | 'A' | 'B' | 'C';
  experiences: Experience[];
  education: string[];
  certifications: string[];
  languages: string[];
  skills: string[];
}

interface Gap {
  key: string;
  level: 'critical' | 'important';
  label: string;
}

interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

interface InterviewReply {
  reply_es: string;
  profile: CandidateProfile;
  gaps: Gap[];
  ready: boolean;
}

interface Draft {
  profile: CandidateProfile;
  turns: Turn[];
  gaps?: Gap[];
  ready?: boolean;
}

interface CVResult {
  ruta: '' | 'A' | 'B' | 'C';
  diagnostico_es: string;
  estrategia_es: string;
  recomendaciones_es: string[];
  cv: BuiltCv;
  full_text: string;
  base_cv_text: string;
  removed: number;
  requirements?: Requirement[];
}

interface Letter {
  letter: string;
  notes_es: string;
}

type Stage = 'start' | 'chat' | 'result' | 'letter';

const ROUTE_LABELS: Record<string, string> = {
  A: 'Experiencia directa',
  B: 'Experiencia transferible',
  C: 'Experiencia práctica',
};

const REQUIREMENT_STYLES: Record<Requirement['status'], { label: string; style: string }> = {
  MATCH: { label: 'Coincide', style: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' },
  TRANSFERABLE: { label: 'Transferible', style: 'bg-sky-100 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400' },
  MISSING: { label: 'Te falta', style: 'bg-rose-100 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400' },
  UNKNOWN: { label: 'Por confirmar', style: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' },
};

const CRITICAL_TOTAL = 4; // nombre, puesto, una experiencia completa y la ruta

const emptyProfile = (): CandidateProfile => ({
  fullName: '', city: '', phone: '', email: '', teams: '', targetRole: '', industry: '', englishLevel: '',
  route: '', experiences: [], education: [], certifications: [], languages: [], skills: [],
});

const inputClass =
  'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white p-2.5 text-sm focus:bg-white dark:focus:bg-slate-800 focus:border-[#C89B3C] focus:outline-none focus:ring-2 focus:ring-[#C89B3C]/20';

const errorClass =
  'text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-lg px-3 py-2';

export default function CVBuilderModal({ isOpen, userId, onClose, onSaved, job, slot: initialSlot = 'A', savedOffers = [], letterOnly = false }: CVBuilderModalProps) {
  // La ruta se puede cambiar con los botones Ruta A / Ruta B de la pantalla de inicio
  const [chosenSlot, setChosenSlot] = useState<CvSlot | null>(null);
  const slot: CvSlot = chosenSlot ?? initialSlot;
  // Lo ya guardado del CV de la Ruta B, para no perder sus otros campos al guardar
  const cvBRef = useRef<NonNullable<CvBData>>({});
  const [stage, setStage] = useState<Stage>('start');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  // Pantalla de inicio
  const [targetRole, setTargetRole] = useState('');
  const [rutas, setRutas] = useState<{ a: Puesto | null; b: Puesto | null }>({ a: null, b: null });
  const [englishLevel, setEnglishLevel] = useState('');
  const [startMode, setStartMode] = useState<'scratch' | 'existing'>('existing');
  const [file, setFile] = useState<File | null>(null);
  const [pastedCv, setPastedCv] = useState('');
  const [seedProfile, setSeedProfile] = useState<CandidateProfile>(emptyProfile());
  const [savedDraft, setSavedDraft] = useState<Draft | null>(null);

  // Entrevista
  const [profile, setProfile] = useState<CandidateProfile>(emptyProfile());
  const [turns, setTurns] = useState<Turn[]>([]);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [ready, setReady] = useState(false);
  const [input, setInput] = useState('');
  const [attached, setAttached] = useState<Attachment | null>(null);
  const dictation = useDictation((text) => setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text)));
  const [attaching, setAttaching] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const [result, setResult] = useState<CVResult | null>(null);
  const [letter, setLetter] = useState<Letter | null>(null);
  const [letterLoading, setLetterLoading] = useState(false);
  const [copiedLetter, setCopiedLetter] = useState(false);
  // Datos opcionales para personalizar la carta; si abrió el CV desde una oferta, parten de ella
  const [letterCompany, setLetterCompany] = useState(job?.employerName || '');
  const [letterRole, setLetterRole] = useState(job?.title || '');
  const [letterContactName, setLetterContactName] = useState('');
  const [letterDuties, setLetterDuties] = useState(job?.duties || '');
  // Oferta guardada elegida para la carta ('-1' = escribir manualmente)
  const [letterOfferIdx, setLetterOfferIdx] = useState('-1');
  const [letterOfferLoading, setLetterOfferLoading] = useState(false);
  const letterPickSeq = useRef(0);
  const pickLetterOffer = async (value: string) => {
    setLetterOfferIdx(value);
    const offer = savedOffers[Number(value)];
    if (!offer) return;
    const seq = ++letterPickSeq.current;
    setLetterCompany(offer.company);
    setLetterRole(offer.role);
    setLetterContactName('');
    setLetterDuties('');
    // El CRM no guarda las funciones: se buscan en el catálogo de ofertas
    setLetterOfferLoading(true);
    const duties = await fetchJobDuties(offer.company, offer.role).catch(() => '');
    if (seq !== letterPickSeq.current) return; // eligió otra mientras tanto
    setLetterDuties(duties.slice(0, 1500));
    setLetterOfferLoading(false);
  };
  const [downloading, setDownloading] = useState<'cv' | 'letter' | 'cv-pdf' | 'letter-pdf' | null>(null);

  // Cada vez que se abre: vuelve al inicio y precarga lo que ya haya guardado
  useEffect(() => {
    if (!isOpen || !userId) return;
    // Cada vez que se abre la ventana vuelve a su estado inicial (la ventana no se desmonta al cerrarse)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStage('start');
    setError(null);
    setResult(null);
    setLetter(null);
    setFile(null);
    setPastedCv('');
    (async () => {
      const [{ data }, { data: auth }] = await Promise.all([
        supabase
          .from('profiles')
          .select('full_name, target_role, industry, english_level, nivel_ingles, experiencia_industria, experiencia_industria_b, skills, cv_draft, cv_b')
          .eq('id', userId)
          .maybeSingle(),
        supabase.auth.getUser(),
      ]);
      const seed = emptyProfile();
      seed.fullName = data?.full_name || '';
      seed.email = auth.user?.email || '';
      // Rutas del Mapa: la A (mayor experiencia) y la B (secundaria) se ofrecen como puesto del CV
      const rutaA = puestoOf(data?.experiencia_industria);
      const rutaB = puestoOf(data?.experiencia_industria_b);
      setRutas({ a: rutaA, b: rutaB });
      const cvB: NonNullable<CvBData> = data?.cv_b && typeof data.cv_b === 'object' ? data.cv_b : {};
      cvBRef.current = cvB;
      // Sin puesto guardado, el CV parte del puesto de su ruta
      seed.targetRole = slot === 'B' ? cvB.target_role || rutaB?.role || '' : data?.target_role || rutaA?.role || '';
      seed.industry = slot === 'B' ? data?.experiencia_industria_b || '' : data?.industry || data?.experiencia_industria || '';
      seed.englishLevel = data?.english_level || data?.nivel_ingles || '';
      seed.skills = slot === 'B' ? (Array.isArray(cvB.skills) ? cvB.skills : []) : Array.isArray(data?.skills) ? data.skills : [];
      setSeedProfile(seed);
      setTargetRole(seed.targetRole);
      setEnglishLevel(seed.englishLevel);
      const draft = slot === 'B' ? (cvB.cv_draft as Draft | undefined) : data?.cv_draft;
      const usable = draft?.profile && Array.isArray(draft?.turns) ? draft : null;
      setSavedDraft(usable);
      if (letterOnly && usable) {
        setProfile(usable.profile);
        setStage('letter');
      }
    })();
  }, [isOpen, userId, slot, letterOnly]);

  // Al cerrar, la próxima vez vuelve a la ruta con la que se abrió
  useEffect(() => {
    // Reiniciar al cerrar es justo lo buscado
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!isOpen) setChosenSlot(null);
  }, [isOpen]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, loading]);

  const stopDictation = dictation.stop;
  useEffect(() => {
    if (!isOpen) stopDictation();
  }, [isOpen, stopDictation]);

  useBackToClose(isOpen, onClose);
  if (!isOpen) return null;

  const criticalGaps = gaps.filter((g) => g.level === 'critical');
  const done = Math.max(0, CRITICAL_TOTAL - criticalGaps.length);

  const saveDraft = (draft: Draft) => {
    // Sin await a propósito: si falla el guardado del borrador la entrevista sigue igual
    const trimmed = { ...draft, turns: draft.turns.slice(-30) };
    if (slot === 'B') cvBRef.current = { ...cvBRef.current, cv_draft: trimmed };
    supabase
      .from('profiles')
      .upsert({ id: userId, ...(slot === 'B' ? { cv_b: cvBRef.current } : { cv_draft: trimmed }), ...(draft.profile?.fullName?.trim() ? { full_name: draft.profile.fullName.trim() } : {}) })
      .then((r: { error: { message: string } | null }) => r.error && console.error('No se pudo guardar el borrador del CV:', r.error.message));
  };

  const callInterview = async (payload: Record<string, unknown>): Promise<InterviewReply> => {
    const res = await aiFetch('/api/cv/interview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, job: jobPayload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo procesar tu respuesta. Intenta de nuevo.');
    return data;
  };

  const applyReply = (data: InterviewReply, base: Turn[]) => {
    const nextTurns: Turn[] = [...base, { role: 'assistant', text: data.reply_es }];
    setTurns(nextTurns);
    setProfile(data.profile);
    setGaps(data.gaps);
    setReady(data.ready);
    saveDraft({ profile: data.profile, turns: nextTurns, gaps: data.gaps, ready: data.ready });
  };

  const handleStart = async () => {
    setError(null);
    const base: CandidateProfile = { ...seedProfile, targetRole: targetRole.trim(), englishLevel };
    if (!base.targetRole) {
      setError('Dinos a qué puesto apuntas para empezar.');
      return;
    }
    let doc: { base64: string; mediaType: string } | undefined;
    let cvText = '';
    if (startMode === 'existing') {
      if (file) {
        try {
          const att = await prepareAttachment(file);
          if (att.kind === 'doc') doc = { base64: att.base64, mediaType: att.mediaType };
          else cvText = att.text;
        } catch (err) {
          setError(errorMessage(err));
          return;
        }
      } else if (pastedCv.trim().length < 30) {
        setError('Sube tu CV (PDF, foto o Word) o pega su texto.');
        return;
      } else {
        cvText = pastedCv;
      }
    }
    setLoading(true);
    try {
      const data = await callInterview({
        profile: base,
        turns: [],
        document: doc,
        pastedCv: cvText || undefined,
      });
      setStage('chat');
      applyReply(data, []);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // La carta se arma con el perfil guardado: no hace falta generar ni descargar el CV antes
  const openLetterOnly = (p: CandidateProfile) => {
    setProfile(p);
    setError(null);
    setStage('letter');
  };

  const resumeDraft = () => {
    if (!savedDraft) return;
    setError(null);
    setProfile(savedDraft.profile);
    setTurns(savedDraft.turns);
    setGaps(savedDraft.gaps || []);
    setReady(!!savedDraft.ready);
    setStage('chat');
  };

  // Con una oferta y un perfil ya guardado no hace falta entrevistar de nuevo: se genera directo.
  // Si el perfil no alcanza, el servidor lo dice y la persona puede seguir la conversación.
  const adaptFromDraft = async () => {
    if (!savedDraft) return;
    setProfile(savedDraft.profile);
    setTurns(savedDraft.turns);
    setGaps(savedDraft.gaps || []);
    setReady(!!savedDraft.ready);
    await handleGenerate(savedDraft.profile);
  };

  const handleLetter = async () => {
    setError(null);
    setLetterLoading(true);
    try {
      const res = await aiFetch('/api/cv/cover-letter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile, job: letterJob, contact_name: letterContactName.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo generar la carta.');
      setLetter(data);
    } catch (err) {
      setError(errorMessage(err, 'No se pudo generar la carta. Intenta de nuevo.'));
    } finally {
      setLetterLoading(false);
    }
  };

  const handleCopyLetter = async () => {
    if (!letter) return;
    try {
      await navigator.clipboard.writeText(letter.letter);
      setCopiedLetter(true);
      setTimeout(() => setCopiedLetter(false), 2000);
    } catch {
      window.prompt('Copia tu carta manualmente:', letter.letter);
    }
  };

  const letterContact = { targetRole: letterRole.trim() || profile.targetRole, company: letterCompany.trim() || undefined, phone: profile.phone, email: profile.email, city: profile.city };

  const handleDownloadLetterPdf = async () => {
    if (!letter) return;
    setDownloading('letter-pdf');
    setError(null);
    try {
      downloadBlob(await buildLetterPdf(letter.letter, profile.fullName, letterContact), pdfFileName(docxFileName(profile.fullName, 'Cover_Letter')));
    } catch (err) {
      console.error('No se pudo crear el PDF de la carta:', err);
      setError('No se pudo crear el PDF. Usa Copiar o descarga el Word.');
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadLetter = async () => {
    if (!letter) return;
    setDownloading('letter');
    setError(null);
    try {
      downloadBlob(await buildLetterDocx(letter.letter, profile.fullName, letterContact), docxFileName(profile.fullName, 'Cover_Letter'));
    } catch (err) {
      console.error('No se pudo crear el Word de la carta:', err);
      setError('No se pudo crear el archivo Word. Usa Copiar y pégala en Word.');
    } finally {
      setDownloading(null);
    }
  };

  const handleSend = async () => {
    const typed = input.trim();
    if ((!typed && !attached) || loading || attaching) return;
    dictation.stop();
    setError(null);
    const file = attached;
    const text = file ? `${typed || 'Te adjunto un archivo con mi información.'}\n📎 ${file.name}` : typed;
    const base: Turn[] = [...turns, { role: 'user', text }];
    setTurns(base);
    setInput('');
    setAttached(null);
    setLoading(true);
    try {
      applyReply(
        await callInterview({
          profile,
          turns: base,
          ...(file?.kind === 'doc' ? { document: { base64: file.base64, mediaType: file.mediaType } } : {}),
          ...(file?.kind === 'text' ? { pastedCv: file.text } : {}),
        }),
        base
      );
    } catch (err) {
      // Devuelve el mensaje y el archivo al cuadro para que no se pierdan
      setTurns(turns);
      setInput(typed);
      setAttached(file);
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const jobPayload = job ? { title: job.title, employer_name: job.employerName, job_duties: job.duties } : undefined;
  // Solo se manda la oferta de la carta si la persona llenó algo; sin datos, sale genérica como antes
  const letterJob =
    letterCompany.trim() || letterRole.trim() || letterDuties.trim()
      ? { title: letterRole.trim() || profile.targetRole, employer_name: letterCompany.trim(), job_duties: letterDuties.trim() }
      : jobPayload;

  const handleGenerate = async (profileArg?: CandidateProfile) => {
    setError(null);
    setLoading(true);
    try {
      const res = await aiFetch('/api/cv/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: profileArg || profile, job: jobPayload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo generar el CV.');
      setResult(data);
      setLetter(null);
      setStage('result');
    } catch (err) {
      setError(errorMessage(err, 'No se pudo generar el CV. Intenta de nuevo.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!result) return;
    setSaving(true);
    setError(null);
    const draft = { profile, turns: turns.slice(-30), gaps, ready };
    // Cada ruta guarda su CV aparte: guardar el de la B nunca toca el de la A (y al revés)
    const { error: dbError } = await supabase.from('profiles').upsert(
      slot === 'B'
        ? {
            id: userId,
            ...(profile.fullName?.trim() ? { full_name: profile.fullName.trim() } : {}),
            english_level: profile.englishLevel,
            cv_b: {
              ...cvBRef.current,
              target_role: profile.targetRole,
              base_cv_text: result.base_cv_text,
              skills: result.cv.skills,
              route: result.ruta || undefined,
              cv_en: { cv: result.cv, full_text: result.full_text },
              cv_draft: draft,
              ...(letter ? { cover_letter_en: letter.letter } : {}),
              updated_at: new Date().toISOString(),
            },
          }
        : {
            id: userId,
            ...(profile.fullName?.trim() ? { full_name: profile.fullName.trim() } : {}),
            target_role: profile.targetRole,
            industry: profile.industry,
            english_level: profile.englishLevel,
            skills: result.cv.skills,
            base_cv_text: result.base_cv_text,
            cv_route: result.ruta || null,
            cv_en: { cv: result.cv, full_text: result.full_text },
            cv_draft: draft,
            ...(letter ? { cover_letter_en: letter.letter } : {}),
          }
    );
    setSaving(false);
    if (dbError) {
      setError('No se pudo guardar tu CV. Intenta de nuevo.');
      return;
    }
    onSaved?.();
    onClose();
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.full_text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copia tu CV manualmente:', result.full_text);
    }
  };

  const handleDownloadPdf = async () => {
    if (!result) return;
    setDownloading('cv-pdf');
    setError(null);
    try {
      downloadBlob(await buildCvPdf(result.cv), pdfFileName(docxFileName(result.cv.header.fullName, 'CV')));
    } catch (err) {
      console.error('No se pudo crear el PDF del CV:', err);
      setError('No se pudo crear el PDF. Usa Copiar o descarga el Word.');
    } finally {
      setDownloading(null);
    }
  };

  // El Word se arma en el navegador: la librería se descarga solo la primera vez que se pide
  const handleDownload = async () => {
    if (!result) return;
    setDownloading('cv');
    setError(null);
    try {
      downloadBlob(await buildCvDocx(result.cv), docxFileName(result.cv.header.fullName, 'CV'));
    } catch (err) {
      console.error('No se pudo crear el Word del CV:', err);
      setError('No se pudo crear el archivo Word. Usa Copiar y pégalo en Word.');
    } finally {
      setDownloading(null);
    }
  };

  // Con una oferta, al volver a la conversación se ofrece de entrada lo que todavía no se puede respaldar
  const backToChat = () => {
    const open = (result?.requirements || []).filter((r) => r.status === 'UNKNOWN' || r.status === 'MISSING');
    const alreadyAsked = turns[turns.length - 1]?.text.startsWith('Para esta oferta');
    if (job && open.length > 0 && !alreadyAsked) {
      const list = open.slice(0, 4).map((r) => `• ${r.requirement_es}`).join('\n');
      setTurns((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `Para esta oferta todavía no puedo respaldar:\n${list}\n\n¿Has hecho algo parecido, aunque haya sido informal o por poco tiempo? Cuéntame qué hacías, solo lo que de verdad hiciste.`,
        },
      ]);
    }
    setStage('chat');
  };

  const restart = () => {
    setProfile(emptyProfile());
    setTurns([]);
    setGaps([]);
    setReady(false);
    setSavedDraft(null);
    setStage('start');
  };

  // Sección de la carta: se usa debajo del CV y también sola, sin depender de haber generado el CV
  const letterSection = (withBorder: boolean) => (
        <div className={`space-y-2 ${withBorder ? 'border-t border-slate-100 dark:border-slate-800 pt-4' : ''}`}>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Carta de presentación</h3>
          {!letter ? (
            <>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Opcional: con el nombre de la empresa y del contacto, la carta sale personalizada. Si no los tienes, déjalos vacíos.
            </p>
            {savedOffers.length > 0 && (
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Elegir de tus ofertas guardadas
                <select
                  value={letterOfferIdx}
                  onChange={(e) => pickLetterOffer(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-base sm:text-sm font-normal text-slate-800 dark:text-slate-100"
                >
                  <option value="-1">Escribir manualmente...</option>
                  {savedOffers.map((o, i) => (
                    <option key={`${o.company}-${o.role}-${i}`} value={i}>{o.company} — {o.role}</option>
                  ))}
                </select>
                {letterOfferLoading && <span className="mt-1 block font-normal text-slate-500 dark:text-slate-400">Buscando las funciones de la oferta...</span>}
              </label>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { label: 'Empresa', value: letterCompany, set: setLetterCompany, ph: 'Ej. Sugar Bowl Resort', max: 120 },
                { label: 'Puesto', value: letterRole, set: setLetterRole, ph: profile.targetRole || 'Ej. Line Cook', max: 120 },
              ].map((f) => (
                <label key={f.label} className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {f.label}
                  <input
                    value={f.value}
                    onChange={(e) => f.set(e.target.value)}
                    maxLength={f.max}
                    placeholder={f.ph}
                    autoComplete="off"
                    enterKeyHint="next"
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-base sm:text-sm font-normal text-slate-800 dark:text-slate-100"
                  />
                </label>
              ))}
            </div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Nombre del contacto o HR (si lo tienes)
              <input
                value={letterContactName}
                onChange={(e) => setLetterContactName(e.target.value)}
                maxLength={80}
                placeholder="Ej. Ms. Smith o Alex Smith"
                autoComplete="off"
                enterKeyHint="next"
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-base sm:text-sm font-normal text-slate-800 dark:text-slate-100"
              />
            </label>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="letter-duties" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Funciones de la oferta (opcional)
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const text = await navigator.clipboard.readText();
                      if (text.trim()) setLetterDuties(text.trim().slice(0, 1500));
                    } catch {
                      // Sin permiso al portapapeles: la persona puede pegar a mano en el cuadro
                    }
                  }}
                  className="shrink-0 flex items-center gap-1 text-xs font-bold text-[#0B4079] dark:text-amber-300 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5"
                >
                  <Copy className="w-3.5 h-3.5" /> Pegar
                </button>
              </div>
              <textarea
                id="letter-duties"
                value={letterDuties}
                onChange={(e) => setLetterDuties(e.target.value)}
                maxLength={1500}
                rows={4}
                placeholder="Copia la descripción del puesto en la página de la oferta y pégala aquí."
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-base sm:text-sm font-normal text-slate-800 dark:text-slate-100"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Si las pegas, la carta se ajusta mejor a lo que pide la oferta. Sin ellas, la carta usa solo tu experiencia, el puesto y la empresa.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLetter}
              disabled={letterLoading}
              className={`w-full flex items-center justify-center gap-2 rounded-xl border py-3 text-sm font-bold disabled:opacity-50 ${
                // En la ventana de solo la carta es el botón principal; debajo del CV es secundario
                withBorder ? 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800' : 'border-[#C89B3C] bg-[#C89B3C] text-[#08131F] hover:bg-[#b08833] shadow-md'
              }`}
            >
              {letterLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              {letterLoading ? 'Escribiendo tu carta...' : 'Crear mi carta de presentación'}
            </button>
            </>
          ) : (
            <>
              <pre className="whitespace-pre-wrap text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 max-h-64 overflow-y-auto font-sans">
                {letter.letter}
              </pre>
              {letter.notes_es && (
                <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg px-3 py-2">
                  💡 {letter.notes_es}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleCopyLetter}
                  className="flex items-center justify-center gap-1.5 text-sm sm:text-xs font-semibold border border-slate-300 dark:border-slate-700 dark:text-slate-200 rounded-xl py-3 sm:py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {copiedLetter ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLetter ? 'Copiada' : 'Copiar carta'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadLetter}
                  disabled={downloading === 'letter'}
                  className="flex items-center justify-center gap-1.5 text-sm sm:text-xs font-semibold border border-slate-300 dark:border-slate-700 dark:text-slate-200 rounded-xl py-3 sm:py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {downloading === 'letter' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Descargar Word
                </button>
                <button
                  type="button"
                  onClick={handleDownloadLetterPdf}
                  disabled={downloading === 'letter-pdf'}
                  className="flex items-center justify-center gap-1.5 text-sm sm:text-xs font-semibold border border-slate-300 dark:border-slate-700 dark:text-slate-200 rounded-xl py-3 sm:py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {downloading === 'letter-pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Descargar PDF
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLetter(null);
                  setLetterContactName('');
                }}
                className="w-full text-sm sm:text-xs font-semibold text-slate-600 dark:text-slate-300 underline underline-offset-2 py-2"
              >
                Hacer otra carta (para otra empresa)
              </button>
            </>
          )}
        </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#08131F]/80 backdrop-blur-md p-4">
      {/* Shell fijo (no scrollea): así el botón cerrar no se va con el contenido */}
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden">
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-3 top-3 z-10 p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="px-6 pt-6 pb-3 pr-14 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-2xl font-extrabold text-[#08131F] dark:text-white">
            {stage === 'letter' ? 'Tu carta de presentación' : stage === 'result' ? 'Tu currículum en inglés' : job ? 'Adapta tu CV a esta oferta' : 'Arma tu CV'}
          </h2>
          {stage === 'chat' && (
            <div className="mt-2 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden" aria-hidden="true">
                <div className="h-full bg-[#C89B3C] transition-all duration-500" style={{ width: `${(done / CRITICAL_TOTAL) * 100}%` }} />
              </div>
              <span>Datos clave: {done} de {CRITICAL_TOTAL}</span>
            </div>
          )}
        </div>

        {/* ---------- INICIO ---------- */}
        {stage === 'start' && (
          <div className="p-6 space-y-4 overflow-y-auto">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Te hago unas preguntas sobre tu experiencia real y armo tu CV en inglés. Nada se inventa: solo usamos lo que tú nos cuentes.
            </p>

            {letterOnly && !savedDraft && (
              <p role="status" className="rounded-xl border border-[#C89B3C]/40 bg-amber-50 dark:bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-300">
                Para escribir tu carta primero necesito conocer tu experiencia. Responde las preguntas y luego toca &quot;Solo la carta&quot;.
              </p>
            )}

            {job && (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  Vas a adaptar tu CV a: <strong>{job.title}</strong>
                  {job.employerName ? ` — ${job.employerName}` : ''}
                </p>
                {savedDraft && (
                  <button
                    type="button"
                    onClick={adaptFromDraft}
                    disabled={loading}
                    className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs py-2.5"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    {loading ? 'Adaptando...' : 'Usar mi perfil guardado y adaptar el CV'}
                  </button>
                )}
              </div>
            )}

            {savedDraft && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between gap-3">
                <p className="text-xs text-slate-700 dark:text-slate-300">¿Solo necesitas una carta de presentación? Usa tu perfil guardado.</p>
                <button
                  type="button"
                  onClick={() => openLetterOnly(savedDraft.profile)}
                  className="shrink-0 flex items-center gap-1.5 text-xs font-bold border border-slate-300 dark:border-slate-600 dark:text-slate-100 rounded-lg px-3 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <FileText className="w-3.5 h-3.5" /> Crear carta
                </button>
              </div>
            )}

            {savedDraft && (
              <div className="rounded-xl border border-[#C89B3C]/40 bg-amber-50 dark:bg-amber-500/10 p-3 flex items-center justify-between gap-3">
                <p className="text-xs text-amber-900 dark:text-amber-300">Tienes una conversación guardada. ¿Quieres seguir donde la dejaste?</p>
                <button
                  type="button"
                  onClick={resumeDraft}
                  className="shrink-0 text-xs font-bold bg-[#C89B3C] text-[#08131F] rounded-lg px-3 py-1.5 hover:bg-[#b08833]"
                >
                  Continuar
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cv-target-role" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Puesto al que apuntas</label>
                <input id="cv-target-role" type="text" placeholder="Ej: Housekeeper" value={targetRole} onChange={(e) => setTargetRole(e.target.value)} className={inputClass} />
                {(rutas.a || rutas.b) && (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex flex-wrap gap-1.5">
                      {([['Ruta A', rutas.a], ['Ruta B', rutas.b]] as const).map(([name, r]) =>
                        r ? (
                          <button
                            key={name}
                            type="button"
                            onClick={() => {
                              // Cada ruta tiene su propio CV: cambiar de ruta carga el de esa ruta
                              const next: CvSlot = name === 'Ruta B' ? 'B' : 'A';
                              if (next === slot) setTargetRole(r.role);
                              else setChosenSlot(next);
                            }}
                            aria-pressed={(name === 'Ruta B' ? 'B' : 'A') === slot}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                              (name === 'Ruta B' ? 'B' : 'A') === slot
                                ? 'border-[#C89B3C] bg-[#C89B3C]/15 text-[#08131F] dark:text-white'
                                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {name}: {r.role}
                          </button>
                        ) : null
                      )}
                    </div>
                    {rutas.b && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {`Estás armando el CV de tu Ruta ${slot}${slot === 'A' ? ' (tu postulación principal)' : ' (la secundaria)'}. Cada ruta guarda su propio CV: guardar este no cambia el de la otra.`}
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div>
                <label htmlFor="cv-english-level" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Nivel de inglés</label>
                <select id="cv-english-level" value={englishLevel} onChange={(e) => setEnglishLevel(e.target.value)} className={inputClass}>
                  <option value="">Prefiero decirlo después</option>
                  <option value="Básico">Básico</option>
                  <option value="Intermedio">Intermedio</option>
                  <option value="Avanzado">Avanzado / Fluido</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Cómo quieres empezar">
              {([
                ['existing', 'Subir mi CV (recomendado)', FileText],
                ['scratch', 'Empezar de cero', Sparkles],
              ] as const).map(([mode, label, Icon]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={startMode === mode}
                  onClick={() => setStartMode(mode)}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                    startMode === mode
                      ? 'border-[#C89B3C] bg-amber-50 dark:bg-amber-500/10 text-[#08131F] dark:text-amber-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" /> {label}
                </button>
              ))}
            </div>

            {startMode === 'existing' && (
              <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 py-4 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Upload className="w-4 h-4" />
                  {file ? file.name : 'Subir mi CV (PDF, foto o Word, máx. 3 MB)'}
                  <input
                    type="file"
                    accept={ATTACH_ACCEPT}
                    className="sr-only"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
                {!file && (
                  <>
                    <p className="text-[11px] text-center text-slate-400 dark:text-slate-500">o pega el texto de tu CV</p>
                    <textarea
                      rows={4}
                      aria-label="Texto de tu CV"
                      value={pastedCv}
                      onChange={(e) => setPastedCv(e.target.value)}
                      placeholder="Pega aquí el contenido de tu CV..."
                      className={inputClass}
                    />
                  </>
                )}
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Es lo mejor para entenderte. Sirve aunque esté en español, incompleto o sin formato estadounidense: lo leemos, resumimos lo que entendimos y solo te preguntamos lo que falte. Si no tienes CV, elige “Empezar de cero”. No lo reemplazamos.
                </p>
              </div>
            )}

            {error && <p className={errorClass}>{error}</p>}

            <button
              type="button"
              onClick={handleStart}
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#08131F] py-3 text-sm font-bold text-white shadow-md hover:bg-[#08131F]/90 disabled:opacity-50 transition"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-[#C89B3C]" />}
              {loading ? 'Preparando...' : savedDraft ? 'Empezar de nuevo' : 'Comenzar'}
            </button>
          </div>
        )}

        {/* ---------- ENTREVISTA ---------- */}
        {stage === 'chat' && (
          <>
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3 min-h-[16rem]" role="log" aria-live="polite" aria-label="Conversación">
              {turns.map((t, i) => (
                <div key={i} className={`flex ${t.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <p
                    className={`max-w-[85%] whitespace-pre-wrap text-sm rounded-2xl px-3.5 py-2.5 ${
                      t.role === 'user'
                        ? 'bg-[#0B4079] text-white rounded-br-md'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-md'
                    }`}
                  >
                    {t.text}
                  </p>
                </div>
              ))}
              {loading && (
                <div className="flex justify-start">
                  <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 rounded-2xl px-3.5 py-2.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Pensando...
                  </p>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              {turns.length > 0 && profile.experiences.length > 0 && (
                <details className="rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
                  <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-100">Esto entendí de ti</summary>
                  <div className="mt-2 space-y-1.5">
                    {profile.targetRole && <p>{`Puesto: ${profile.targetRole}${profile.route && ROUTE_LABELS[profile.route] ? ` · ${ROUTE_LABELS[profile.route]}` : ''}`}</p>}
                    <ul className="list-disc pl-4 space-y-0.5">
                      {profile.experiences.map((x) => (
                        <li key={x.id}>{[x.title, x.company, x.duration].filter(Boolean).join(' · ') || 'Experiencia'}</li>
                      ))}
                    </ul>
                    {(() => {
                      const tools = Array.from(new Set(profile.experiences.flatMap((x) => x.tools || []))).slice(0, 10);
                      return tools.length ? <p>{`Herramientas: ${tools.join(', ')}`}</p> : null;
                    })()}
                    {gaps.length > 0 && <p className="text-slate-500 dark:text-slate-400">{`Todavía falta: ${gaps.map((g) => g.label.toLowerCase()).join(' · ')}`}</p>}
                    <p className="text-slate-500 dark:text-slate-400">Si algo no es correcto, escríbelo en el chat y lo corrijo.</p>
                  </div>
                </details>
              )}
              {ready && (
                <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 px-3 py-2">
                  <p className="w-full sm:w-auto sm:flex-1 text-xs text-emerald-800 dark:text-emerald-300">Ya tengo lo necesario. Puedes generar tu CV o seguir agregando detalle.</p>
                  <button
                    type="button"
                    onClick={() => handleGenerate()}
                    disabled={loading}
                    className="shrink-0 flex items-center gap-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg px-3 py-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Generar mi CV
                  </button>
                  <button
                    type="button"
                    onClick={() => openLetterOnly(profile)}
                    disabled={loading}
                    className="shrink-0 flex items-center gap-1.5 text-xs font-bold border border-emerald-600 text-emerald-700 dark:text-emerald-300 disabled:opacity-50 rounded-lg px-3 py-1.5"
                  >
                    <FileText className="w-3.5 h-3.5" /> Solo la carta
                  </button>
                </div>
              )}
              {!ready && criticalGaps.length > 0 && turns.length > 0 && (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">Todavía falta: {criticalGaps.map((g) => g.label.toLowerCase()).join(' · ')}</p>
              )}
              {error && <p className={errorClass}>{error}</p>}
              {dictation.error && <p className={errorClass}>{dictation.error}</p>}
              {attached && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Paperclip className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{attached.name}</span>
                  </span>
                  <button type="button" onClick={() => setAttached(null)} aria-label="Quitar archivo" className="shrink-0 font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-200">
                    Quitar
                  </button>
                </div>
              )}
              <div className="flex items-end gap-2">
                <label
                  className={`shrink-0 rounded-xl border border-slate-300 dark:border-slate-700 p-3 text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer ${loading || attaching ? 'opacity-50 pointer-events-none' : ''}`}
                  title="Adjuntar CV, foto o documento (PDF, foto o Word)"
                >
                  {attaching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
                  <span className="sr-only">Adjuntar archivo</span>
                  <input
                    type="file"
                    accept={ATTACH_ACCEPT}
                    className="sr-only"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      setError(null);
                      setAttaching(true);
                      try {
                        setAttached(await prepareAttachment(f));
                      } catch (err) {
                        setError(errorMessage(err));
                      } finally {
                        setAttaching(false);
                      }
                    }}
                  />
                </label>
                {dictation.supported && (
                  <button
                    type="button"
                    onClick={dictation.listening ? dictation.stop : dictation.start}
                    disabled={loading}
                    aria-label={dictation.listening ? 'Detener dictado' : 'Dictar con la voz'}
                    title={dictation.listening ? 'Detener dictado' : 'Dictar con la voz'}
                    className={`shrink-0 rounded-xl border p-3 transition disabled:opacity-50 ${
                      dictation.listening
                        ? 'border-rose-500 bg-rose-50 text-rose-600 dark:bg-rose-500/10 animate-pulse'
                        : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {dictation.listening ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                )}
                <textarea
                  rows={2}
                  aria-label="Tu respuesta"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder="Escribe tu respuesta o adjunta un archivo con el clip..."
                  className={`${inputClass} resize-none`}
                />
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={loading || attaching || (!input.trim() && !attached)}
                  aria-label="Enviar"
                  className="shrink-0 rounded-xl bg-[#C89B3C] hover:bg-[#b08833] disabled:opacity-50 text-[#08131F] p-3 transition"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
              <button type="button" onClick={restart} className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-300">
                <RotateCcw className="w-3 h-3" /> Empezar de nuevo
              </button>
            </div>
          </>
        )}

        {/* ---------- SOLO CARTA ---------- */}
        {stage === 'letter' && (
          <div className="p-6 space-y-4 overflow-y-auto">
            {letterSection(false)}
            {error && <p className={errorClass}>{error}</p>}
            <div className="flex gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStage(ready || !savedDraft ? 'chat' : 'start');
                }}
                className="w-1/3 flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 py-3 text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                <ArrowLeft className="w-4 h-4" /> Volver
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-2/3 rounded-xl border border-slate-300 dark:border-slate-700 py-3 text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                Listo
              </button>
            </div>
          </div>
        )}

        {/* ---------- RESULTADO ---------- */}
        {stage === 'result' && result && (
          <div className="p-6 space-y-4 overflow-y-auto">
            {(result.diagnostico_es || result.ruta) && (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5">
                {result.ruta && (
                  <span className="inline-block text-[11px] font-bold bg-[#0B4079] text-white rounded-full px-2.5 py-0.5">
                    Tipo de experiencia: {ROUTE_LABELS[result.ruta]}
                  </span>
                )}
                {result.diagnostico_es && <p className="text-xs text-slate-700 dark:text-slate-300">{result.diagnostico_es}</p>}
                {result.estrategia_es && <p className="text-xs text-slate-500 dark:text-slate-400">{result.estrategia_es}</p>}
              </div>
            )}

            {result.requirements && result.requirements.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Tu perfil frente a la oferta</h3>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                  {result.requirements.map((r, i) => (
                    <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="text-xs text-slate-700 dark:text-slate-300">{r.requirement_es}</span>
                      <span className={`shrink-0 text-[11px] font-bold rounded-full px-2 py-0.5 ${REQUIREMENT_STYLES[r.status].style}`}>
                        {REQUIREMENT_STYLES[r.status].label}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Vista previa</h3>
              <pre className="whitespace-pre-wrap text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 max-h-72 overflow-y-auto font-sans">
                {result.full_text}
              </pre>
              {result.removed > 0 && (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Quitamos {result.removed} {result.removed === 1 ? 'frase' : 'frases'} que no tenían respaldo en lo que nos contaste.
                </p>
              )}
            </div>

            {result.recomendaciones_es.length > 0 && (
              <div className="text-xs text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl px-3.5 py-3 space-y-1">
                <p className="font-bold">Para fortalecerlo:</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {result.recomendaciones_es.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 dark:text-slate-200 rounded-xl py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading === 'cv'}
                className="flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 dark:text-slate-200 rounded-xl py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {downloading === 'cv' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Descargar Word
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={downloading === 'cv-pdf'}
                className="flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 dark:text-slate-200 rounded-xl py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {downloading === 'cv-pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Descargar PDF
              </button>
            </div>

            {letterSection(true)}

            {error && <p className={errorClass}>{error}</p>}

            {job && (
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Esta versión es solo para esta oferta: cópiala o descárgala. No reemplaza tu CV guardado.
              </p>
            )}

            <div className="flex gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={backToChat}
                className="w-1/3 flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 py-3 text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                <ArrowLeft className="w-4 h-4" /> Seguir editando
              </button>
              {job ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="w-2/3 rounded-xl bg-[#C89B3C] py-3 text-sm font-bold text-[#08131F] shadow-md hover:bg-[#b08833] transition"
                >
                  Listo
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="w-2/3 rounded-xl bg-[#C89B3C] py-3 text-sm font-bold text-[#08131F] shadow-md hover:bg-[#b08833] disabled:opacity-50 transition"
                >
                  {saving ? 'Guardando...' : 'Guardar mi CV'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
