import { describe, expect, it } from 'vitest'
import {
  countByStatus, expiresSoon, expiryWords, fileProblem, formatSize, looksLikeHtml, pageLabel,
  searchPages, sortPages, suggestSlug, typeSlug,
} from './lib.ts'
import type { Page } from './types.ts'

const now = Date.parse('2027-01-01T12:00:00Z')
const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString()
const page = (p: Partial<Page>): Page => ({
  slug: 'a', url: '', name: 'a.html', description: '', kind: 'html', fileCount: 1, size: 1, views: 0,
  createdAt: at(0), updatedAt: null, expiresAt: null, status: 'live', passwordProtected: false,
  allowStorage: false, viaApi: false, ...p,
})
const uuid = '3f2a91c0-5b1d-4c6e-9a77-0d1e2f3a4b5c'

describe('slugs', () => {
  it('cleans while typing', () => {
    expect(typeSlug('My Café page')).toBe('my-cafe-page')
    expect(typeSlug('my-')).toBe('my-')
    expect(typeSlug('/a/b')).toBe('a-b')
    expect(typeSlug('x'.repeat(200))).toHaveLength(100)
  })
  it('suggests from the file name, then the title', () => {
    expect(suggestSlug('Trip Plan (v2).html', null)).toBe('trip-plan-v2')
    expect(suggestSlug('index.html', '<title>Q3 &amp; Q4 report</title>')).toBe('q3-q4-report')
    expect(suggestSlug(null, '<p>hi</p>')).toBe('')
    expect(suggestSlug('index.html', '<title>Document</title>')).toBe('')
  })
})

describe('content', () => {
  it('spots HTML', () => {
    expect(looksLikeHtml('<!DOCTYPE html>')).toBe(true)
    expect(looksLikeHtml('  <div class="a">')).toBe(true)
    expect(looksLikeHtml('3 < 4 and 5 > 2')).toBe(false)
  })
  it('checks files', () => {
    expect(fileProblem({ name: 'a.HTM', size: 5 })).toBeNull()
    expect(fileProblem({ name: 'a.pdf', size: 5 })).toMatch(/isn't/)
    expect(fileProblem({ name: 'a.html', size: 11 * 1024 * 1024 })).toMatch(/limit is 10 MB/)
    expect(fileProblem({ name: 'a.zip', size: 11 * 1024 * 1024 })).toBeNull()
    expect(fileProblem({ name: 'a.zip', size: 0 })).toMatch(/empty/)
  })
  it('formats sizes', () => {
    expect([12, 2048, 1572864, 20971520].map(formatSize)).toEqual(['12 B', '2 KB', '1.5 MB', '20 MB'])
  })
})

describe('expiry', () => {
  it('uses plain words', () => {
    expect(expiryWords(null, now)).toBe('No expiry')
    expect(expiryWords(at(0.5), now)).toBe('Under an hour left')
    expect(expiryWords(at(1.5), now)).toBe('1 hour left')
    expect(expiryWords(at(24 * 29.99), now)).toBe('30 days left')
    expect(expiryWords(at(24 * 170), now)).toBe('Expires Jun 20, 2027')
    expect(expiryWords(at(-2), now)).toBe('Expired today')
    expect(expiryWords(at(-25), now)).toBe('Expired 1 day ago')
  })
  it('flags the last three days', () => {
    expect([at(10), at(100), at(-1), null].map((e) => expiresSoon(e, now))).toEqual([true, false, false, false])
  })
})

describe('library', () => {
  it('names random slugs by file or description', () => {
    expect(pageLabel(page({ slug: 'trip', description: 'Plan' }))).toEqual({ title: 'trip', detail: 'Plan' })
    expect(pageLabel(page({ slug: uuid, name: 'menu.html' }))).toEqual({ title: 'menu.html', detail: '3f2a91c0…' })
    expect(pageLabel(page({ slug: uuid, name: 'index.html', description: 'Menu' })).title).toBe('Menu')
  })
  it('searches every word, and pasted links', () => {
    const pages = [page({ slug: 'trip-plan', description: 'Port A' }), page({ slug: 'other' })]
    expect(searchPages(pages, 'port trip')).toHaveLength(1)
    expect(searchPages(pages, 'https://html.4mn.org/trip-plan/')).toHaveLength(1)
    expect(searchPages(pages, ' ')).toHaveLength(2)
  })
  it('sorts and counts', () => {
    const pages = [
      page({ slug: 'old', createdAt: at(-5), views: 9 }),
      page({ slug: 'new', views: 1, status: 'expired' }),
    ]
    expect(sortPages(pages, 'newest')[0]?.slug).toBe('new')
    expect(sortPages(pages, 'views')[0]?.slug).toBe('old')
    expect(countByStatus(pages)).toEqual({ live: 1, expired: 1, archived: 0 })
  })
})
