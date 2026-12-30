import { describe, expect, it } from 'vitest'
import { puestoLegible } from '@/lib/texto'

describe('puestoLegible', () => {
  it('ordena mayúsculas y quita el código', () => {
    expect(puestoLegible('ROOFING LABORER')).toBe('Roofing Laborer')
    expect(puestoLegible('line cook')).toBe('Line Cook')
    expect(puestoLegible('35-3023.00 Fast Food & Counter Workers')).toBe('Fast Food & Counter Workers')
    expect(puestoLegible('CDL DRIVER II')).toBe('CDL Driver II')
  })
  it('respeta lo que ya viene bien escrito', () => {
    expect(puestoLegible('Housekeeper (McDonald Lodge)')).toBe('Housekeeper (McDonald Lodge)')
    expect(puestoLegible(null)).toBe('')
  })
})
