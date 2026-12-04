// Lista cerrada para que el mismo país no se guarde de varias formas
export const PAISES = [
  'Argentina',
  'Belice',
  'Bolivia',
  'Brasil',
  'Canadá',
  'Chile',
  'Colombia',
  'Costa Rica',
  'Cuba',
  'Ecuador',
  'El Salvador',
  'España',
  'Estados Unidos',
  'Guatemala',
  'Haití',
  'Honduras',
  'Jamaica',
  'México',
  'Nicaragua',
  'Panamá',
  'Paraguay',
  'Perú',
  'Puerto Rico',
  'República Dominicana',
  'Uruguay',
  'Venezuela',
  'Otro',
]

// Gentilicios que la gente escribió cuando el campo era de texto libre.
const ALIAS: Record<string, string> = {
  peruano: 'Perú', peruana: 'Perú', mexicano: 'México', mexicana: 'México', mejico: 'México', colombiano: 'Colombia', colombiana: 'Colombia',
}

const clave = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()

// Devuelve el nombre de la lista, o '' si no se reconoce
export function normalizarPais(texto: string | null | undefined): string {
  const k = clave(texto || '')
  return PAISES.find((p) => clave(p) === k) || ALIAS[k] || ''
}
