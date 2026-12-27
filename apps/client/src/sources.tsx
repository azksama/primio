import type { Stream } from './types'

export function sourceInfo(stream: Stream) {
  const text = [stream.name, stream.title, stream.description, stream.behaviorHints?.filename]
    .filter(Boolean)
    .join(' ')
  const resolution = text.match(/\b(2160|1440|1080|720|480|360)p?\b/i)?.[1]
  const quality = resolution ? resolution + 'p' : /\b4k\b/i.test(text) ? '2160p' : ''
  const match = text
    .match(
      /\b(web[ ._-]?dl|web[ ._-]?rip|blu[ ._-]?ray|b[dr]rip|remux|hdtv|dvdrip|cam|telesync)\b/i,
    )?.[1]
    ?.toLowerCase()
    .replace(/[ ._-]/g, '')
  const format = match
    ? (
        {
          webdl: 'WEB-DL',
          webrip: 'WEBRip',
          bluray: 'Blu-ray',
          brrip: 'BRRip',
          bdrip: 'BDRip',
          remux: 'REMUX',
          hdtv: 'HDTV',
          dvdrip: 'DVDRip',
          cam: 'CAM',
          telesync: 'TS',
        } as Record<string, string>
      )[match]
    : ''
  const size = text.match(/\b(\d+(?:[.,]\d+)?)\s*(GiB|MiB|TiB|GB|MB|TB|Go|Mo|To)\b/i)
  const hinted = stream.behaviorHints?.videoSize
  const bytes =
    typeof hinted === 'number' && Number.isFinite(hinted) && hinted > 0
      ? hinted
      : size
        ? Number(size[1].replace(',', '.')) *
          (/i/i.test(size[2]) ? 1024 : 1000) **
            ({ m: 2, g: 3, t: 4 }[size[2][0].toLowerCase()] ?? 0)
        : null
  return { quality, format, bytes }
}
const languagePatterns: [string, RegExp][] = [
  ['fra', /🇫🇷|\b(?:french|français|fra|fre|vff|vfq|truefrench|vf)\b/i],
  ['eng', /🇬🇧|🇺🇸|\b(?:english|anglais|eng)\b/i],
  ['jpn', /🇯🇵|\b(?:japanese|japonais|jpn|jap)\b/i],
  ['deu', /🇩🇪|\b(?:german|deutsch|ger|deu)\b/i],
  ['spa', /🇪🇸|\b(?:spanish|español|spa)\b/i],
  ['por', /🇵🇹|🇧🇷|\b(?:portuguese|português|por)\b/i],
  ['kor', /🇰🇷|\b(?:korean|kor)\b/i],
  ['zho', /🇨🇳|\b(?:chinese|mandarin|zho|chi)\b/i],
  ['ita', /🇮🇹|\b(?:italian|ita)\b/i],
]
export function sourceLanguages(stream: Stream) {
  const lines = [stream.name, stream.title, stream.description]
    .filter(Boolean)
    .join('\n')
    .split(/\n/)
  const subs = lines
    .filter((line) => /\b(?:subtitles?|subs?|sous.titres?)\b|💬/i.test(line))
    .join(' ')
  const audioText = lines
    .filter((line) => !/\b(?:subtitles?|subs?|sous.titres?)\b|💬/i.test(line))
    .join(' ')
  const aliases: Record<string, string> = {
    fr: 'fra',
    fre: 'fra',
    en: 'eng',
    ja: 'jpn',
    de: 'deu',
    ger: 'deu',
    es: 'spa',
    pt: 'por',
    ko: 'kor',
    zh: 'zho',
    it: 'ita',
  }
  const normalize = (codes: string[]) =>
    codes.map((c) => aliases[c.toLowerCase()] ?? c.toLowerCase())
  const audio = [
    ...new Set([
      ...normalize(stream.audioLanguages ?? []),
      ...languagePatterns.filter(([, re]) => re.test(audioText)).map(([code]) => code),
    ]),
  ]
  const subtitles = [
    ...new Set([
      ...normalize(stream.subtitleLanguages ?? []),
      ...normalize((stream.subtitles ?? []).map((s) => s.lang)),
      ...languagePatterns.filter(([, re]) => re.test(subs)).map(([code]) => code),
      ...(/\bvostfr\b/i.test(audioText) ? ['fra'] : []),
    ]),
  ]
  return { audio, subtitles }
}
