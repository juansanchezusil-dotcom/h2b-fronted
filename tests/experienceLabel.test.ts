import { describe, expect, it } from 'vitest'
import { experienceLabel } from '../lib/h2b'

describe('experienceLabel', () => {
  it('0 meses es "Sin experiencia"', () => {
    expect(experienceLabel(0)).toEqual({ text: 'Sin experiencia', none: true })
  })
  it('meses y años', () => {
    expect(experienceLabel(3)?.text).toBe('3 meses de experiencia')
    expect(experienceLabel(1)?.text).toBe('1 mes de experiencia')
    expect(experienceLabel(12)?.text).toBe('1 año de experiencia')
    expect(experienceLabel(24)?.text).toBe('2 años de experiencia')
  })
  it('sin dato no muestra nada', () => {
    expect(experienceLabel(null)).toBeNull()
    expect(experienceLabel(undefined)).toBeNull()
  })
})
