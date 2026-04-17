import { diffPercentage, hasSignificantChange } from '@/lib/site-monitor'

describe('diffPercentage', () => {
  it('returns 0 for identical strings', () => {
    expect(diffPercentage('hello world', 'hello world')).toBe(0)
  })

  it('returns 1 for completely different strings', () => {
    expect(diffPercentage('abc', 'xyz')).toBe(1)
  })

  it('detects ~50% change', () => {
    const pct = diffPercentage('hello world', 'hello earth')
    expect(pct).toBeGreaterThan(0.3)
    expect(pct).toBeLessThan(0.7)
  })
})

describe('hasSignificantChange', () => {
  it('returns false when change is below 5% threshold', () => {
    const a = 'The quick brown fox jumps over the lazy dog'
    const b = 'The quick brown fox jumps over the lazy cat'
    expect(hasSignificantChange(a, b)).toBe(false)
  })

  it('returns true when change is above 5% threshold', () => {
    const a = 'short'
    const b = 'completely different long string with many words'
    expect(hasSignificantChange(a, b)).toBe(true)
  })
})
