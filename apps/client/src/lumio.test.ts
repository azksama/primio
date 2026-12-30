import { describe, expect, it } from 'vitest'
import type { Addon, Meta } from './types'
import { homeRows } from './home-layout'
import {
  lumioLibrary,
  lumioCollection,
  lumioTitles,
  publicLumio,
  lumioFolders,
  lumioMember,
  lumioPage,
  lumioThemes,
  isLumio,
} from './lumio'

const provider: Addon = {
  enabled: true,
  url: 'https://mylumio.tv/sample/manifest.json',
  manifest: {
    id: 'tv.lumio',
    name: 'Lumio · Test',
    version: '2.4.0',
    types: ['movie', 'series'],
    resources: ['catalog'],
    catalogs: [
      { type: 'movie', id: 'top', name: 'Top' },
      { type: 'series', id: 'tv', name: 'Top' },
      { type: 'movie', id: 'a', name: 'Plateformes · Studio · Nouveautés', showInHome: false },
      {
        type: 'movie',
        id: 'b',
        name: 'Genres',
        extra: [{ name: 'genre', isRequired: true, options: ['Comedy'] }],
      },
      {
        type: 'movie',
        id: 'search',
        name: 'Recherche',
        extra: [{ name: 'search', isRequired: true }],
      },
    ],
  },
}
describe('Lumio', () => {
  it('exposes an optional home shelf only while installed and enabled', () => {
    expect(isLumio({ ...provider, enabled: false })).toBe(false)
    expect(homeRows([provider], []).filter((r) => r.id === 'lumio')).toHaveLength(1)
    const saved = [{ id: 'lumio', title: 'Favoris', hidden: true, banner: true }]
    expect(homeRows([provider], saved)[0]).toMatchObject({
      title: 'Favoris',
      hidden: true,
      banner: false,
    })
    expect(homeRows([], saved).some((r) => r.id === 'lumio')).toBe(false)
    expect(lumioFolders({ ...provider, enabled: false })).toEqual([])
  })
  it('keeps declared catalog order, required genres and hidden tile catalogs without search requests', () => {
    const [themes, top, platforms, genres, ...rest] = lumioFolders(provider)
    expect(themes.targets?.map((t) => t.catalog.id)).toEqual(['top', 'tv'])
    expect(top.targets?.map((t) => t.catalog.type)).toEqual(['movie', 'series'])
    expect(platforms.children?.[0].children?.[0].targets?.[0].catalog.id).toBe('a')
    expect(genres.children?.[0].genre).toBe('Comedy')
    expect(rest).toEqual([])
  })
  it('groups available metadata, keeping different media types distinct', () => {
    const item: Meta = {
      id: 'a',
      type: 'movie',
      name: 'Movie',
      releaseInfo: '1999',
      genres: ['Drama'],
      universe: 'Saga',
      cast: ['A'],
      director: ['B'],
    }
    const folders = lumioThemes([item, item, { ...item, type: 'series' }])
    expect(folders).toHaveLength(5)
    expect(folders.every((f) => f.children?.[0].items?.length === 2)).toBe(true)
    expect(folders.some((f) => f.children?.[0].label === '1990')).toBe(true)
    expect(lumioThemes([{ id: 'b', type: 'movie', name: 'B' }])).toEqual([])
  })
  it('resolves private titles by public ID without persisting server paths or credentials in metadata', () => {
    const item = {
      Id: 'local',
      Type: 'Series',
      Name: 'Title',
      IsFolder: true,
      ProviderIds: { Imdb: 'tt1234567', Tmdb: '42' },
      Path: 'private',
      UserData: { x: 'private' },
    }
    const result = lumioMember(item)
    expect(result?.meta).toMatchObject({ id: 'tt1234567', type: 'series', name: 'Title' })
    expect(result?.folder).toBe(false)
    expect(JSON.stringify(result)).not.toContain('private')
    expect(lumioMember({ ...item, ProviderIds: { Tmdb: '42' } })?.meta?.id).toBe('tmdb:42')
    expect(lumioMember({ ...item, ProviderIds: {} })?.meta).toBeUndefined()
    expect(lumioMember({ ...item, Id: '../secret' })).toBeUndefined()
  })
  it('uses the raw server offset, filters bad rows and ends empty responses', () => {
    const data = {
      Items: [null, { Id: 'a', Name: 'Box', Type: 'BoxSet' }, 42],
      TotalRecordCount: 9,
    }
    expect(lumioPage(data, 3)).toEqual({
      rows: [{ id: 'a', label: 'Box', folder: true, image: true }],
      next: 6,
    })
    expect(lumioPage({ ...data, Items: [] }, 6).next).toBeUndefined()
    expect(() => lumioPage({ Items: 'error' }, 0)).toThrow()
  })
})

describe('Lumio public collections', () => {
  const img =
    'https://mylumio.tv/api/moteur/v/abcd/static/assets/plateformes/netflix/signature/vignette.webp'
  const tile = { id: 'netflix', nom: 'Netflix', cat: 'lc.top.netflix.movie', image: img }
  it('only uses the anonymous library for the official origin and discards untrusted art', () => {
    expect(publicLumio(provider)).toBe(true)
    expect(publicLumio({ ...provider, url: 'https://mylumio.tv.example/manifest.json' })).toBe(
      false,
    )
    const [group] = lumioLibrary({
      collections: [
        null,
        {
          id: 'plateformes',
          nom: 'Plateformes',
          image: img,
          tuiles: [tile, { ...tile, id: 'another', image: 'https://elsewhere.test/track' }],
        },
      ],
    })
    expect(group.image).toBe(img)
    expect(group.children?.[0]).toMatchObject({
      label: 'Netflix',
      image: img,
      lines: [{ body: { cat: tile.cat } }],
    })
    expect(group.children?.[1].image).toBeUndefined()
  })
  it('retains the declared order and restricts rows to catalogs and fixed lists', () => {
    const [folder] = lumioCollection({
      tuiles: [
        {
          ...tile,
          lignes: [
            { nom: 'Films', d: { src: { cat: tile.cat, addon: { url: 'private' } } } },
            { nom: 'Séries', d: { src: { cat: 'lc.top.netflix.series' } } },
            { nom: 'Invalid', d: { src: { addon: { url: 'private' } } } },
            { nom: 'Chronologie', d: { src: { liste: { de: 'fige', ids: [['series', 123]] } } } },
          ],
        },
      ],
    })
    expect(folder.lines?.map((l) => l.label)).toEqual(['Films', 'Séries', 'Chronologie'])
    expect(JSON.stringify(folder)).not.toContain('private')
    expect(folder.lines?.[2].body.ids).toEqual([['series', 123]])
  })
  it('keeps actionable titles from valid responses, preserving distinct types', () => {
    const m = { id: 'tmdb:123', type: 'movie', name: 'Demo' }
    expect(
      lumioTitles({
        lignes: [{ metas: [m, null, m, { ...m, type: 'series' }, { ...m, id: '../' }] }],
      }),
    ).toHaveLength(2)
    expect(() => lumioTitles({ lignes: [{ erreur: 'unavailable', metas: [] }] })).toThrow()
  })
})
