'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { reportError } from '@/lib/reportError';

// Tipos mínimos de la API de dictado del navegador (no viene en los tipos de TypeScript)
interface SpeechResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface SpeechEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechResultLike>;
}
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type RecognitionCtor = new () => RecognitionLike;

// Mensaje para la persona según el código de error del navegador
const DICTATION_ERRORS: Record<string, string> = {
  'not-allowed': 'Permite el micrófono en tu navegador para dictar.',
  'service-not-allowed': 'Tu navegador no permite el dictado. Prueba en Chrome o Edge.',
  'audio-capture': 'No encontramos un micrófono. Revisa que esté conectado.',
  network: 'El dictado necesita internet. Revisa tu conexión e intenta de nuevo.',
  'language-not-supported': 'Tu navegador no tiene dictado en español. Prueba en Chrome o Edge.',
};

// Cortes breves de red: se reintenta solo antes de molestar a la persona o al panel
const MAX_NETWORK_RETRIES = 2;
const RETRY_DELAY_MS = 1000;

function getCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

// Dictado por voz: cada frase terminada se entrega a onText. Si el navegador no lo soporta, supported es false.
export function useDictation(onText: (text: string) => void, lang = 'es-419') {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<RecognitionLike | null>(null);
  const onTextRef = useRef(onText);
  const retriesRef = useRef(0);
  const stoppedRef = useRef(false);
  const beginRef = useRef<() => void>(() => {});
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);
  const [supported] = useState(() => getCtor() !== null);

  const stop = useCallback(() => {
    stoppedRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    recRef.current?.stop();
  }, []);

  const begin = useCallback(() => {
    const Ctor = getCtor();
    if (!Ctor) return;
    setError(null);
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) onTextRef.current(r[0].transcript.trim());
      }
    };
    rec.onerror = (e) => {
      // Silencio o la persona lo detuvo: no es una falla
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'network' && !stoppedRef.current && retriesRef.current < MAX_NETWORK_RETRIES) {
        retriesRef.current += 1;
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          if (!stoppedRef.current) beginRef.current();
        }, RETRY_DELAY_MS);
        return;
      }
      setError(DICTATION_ERRORS[e.error] || 'No se pudo usar el dictado. Intenta de nuevo o escribe.');
      // Llega al panel de errores del admin: así un bloqueo general (como el del 21-nov) se ve sin que nadie avise
      reportError('error', `Dictado: ${e.error}`);
    };
    rec.onend = () => {
      if (recRef.current !== rec) return;
      recRef.current = null;
      // Mientras espera el reintento el botón sigue en "escuchando"
      if (!timerRef.current) setListening(false);
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch (err) {
      // Antes este error se perdía y el botón quedaba sin hacer nada
      setListening(false);
      recRef.current = null;
      setError('No se pudo iniciar el dictado. Recarga la página o escribe tu respuesta.');
      reportError('error', err instanceof Error ? new Error(`Dictado al iniciar: ${err.message}`) : 'Dictado al iniciar');
    }
  }, [lang]);

  useEffect(() => {
    beginRef.current = begin;
  }, [begin]);

  const start = useCallback(() => {
    stoppedRef.current = false;
    retriesRef.current = 0;
    begin();
  }, [begin]);

  useEffect(
    () => () => {
      stoppedRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      recRef.current?.stop();
    },
    [],
  );

  return { supported, listening, error, start, stop };
}
