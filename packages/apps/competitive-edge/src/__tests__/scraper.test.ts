import { buildSearchQuery, dedupeUrls, parseTags } from '@/lib/scraper'

describe('buildSearchQuery', () => {
  it('returns a quoted news search string', () => {
    expect(buildSearchQuery('Motive')).toBe('"Motive" fleet management news')
  })
})

describe('dedupeUrls', () => {
  it('filters out urls already in the set', () => {
    const existing = new Set(['https://a.com', 'https://b.com'])
    const candidates = ['https://a.com', 'https://c.com']
    expect(dedupeUrls(candidates, existing)).toEqual(['https://c.com'])
  })
})

describe('parseTags', () => {
  it('trims and lowercases tag strings', () => {
    expect(parseTags(['  AI  ', 'Funding', 'PRODUCT'])).toEqual(['ai', 'funding', 'product'])
  })

  it('returns empty array for empty input', () => {
    expect(parseTags([])).toEqual([])
  })
})
