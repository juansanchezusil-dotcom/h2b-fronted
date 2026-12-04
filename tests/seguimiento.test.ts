import { describe, expect, it } from 'vitest'
import { followupNotice, isFollowupDue } from '../lib/seguimiento'

const DAY = 24 * 60 * 60 * 1000
const now = 100 * DAY
const card = (days: number, extra = {}) => ({ status: 'seguimiento', createdAt: 0, appliedAt: now - days * DAY, ...extra })

describe('seguimiento', () => {
  it('cuenta pendiente solo cuando toca escribir', () => {
    expect(isFollowupDue(card(5), now)).toBe(false)
    expect(isFollowupDue(card(7), now)).toBe(true)
    expect(isFollowupDue(card(8, { followup1At: now }), now)).toBe(false)
    expect(isFollowupDue(card(14, { followup1At: now }), now)).toBe(true)
    expect(isFollowupDue(card(15, { followup2At: now }), now)).toBe(false)
    expect(isFollowupDue(card(9, { replyType: 'rechazo' }), now)).toBe(false)
  })

  it('avisa con anticipación', () => {
    expect(followupNotice(5).text).toBe('⏳ En 2 días toca tu primer seguimiento')
    expect(followupNotice(6).text).toBe('⏳ Mañana toca tu primer seguimiento')
    expect(followupNotice(7).tone).toBe('first')
    expect(followupNotice(10, now).text).toBe('✅ Primer seguimiento enviado. En 4 días toca el segundo')
    expect(followupNotice(14, now).tone).toBe('second')
  })
})
