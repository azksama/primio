import { normalize } from './discovery'
import { collectionKey } from './library-key'
import type { Meta } from './types'

export type Suggestion = { title: string; year?: string; reason: string; order: number }
export type ReplyBlock = string | Suggestion

// Accept the numbered format and older plain-text lists. Everything else
// stays literal. Never turn a URL, provider identifier or markup into a link.
export function replyBlocks(text: string): ReplyBlock[] {
  const blocks: ReplyBlock[] = []
  let lines: string[] = []
  const flush = () => {
    const paragraph = lines.join('\n').trim()
    if (paragraph) blocks.push(paragraph)
    lines = []
  }
  let count = 0
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^(?:(\d{1,2})[.)]|[-•*])\s+(.{1,180}?)\s+[—–-]\s+(.+)$/u)
    const label = match?.[2].replace(/\*\*/g, '').trim()
    const title = label?.replace(/\s*\(\d{4}\)$/, '').trim()
    if (!match || !title || title.length > 150 || count >= 12 || /[<>\[\]\/\\]|:\/\//.test(title)) {
      lines.push(line)
      continue
    }
    flush()
    count++
    blocks.push({ order: Number(match[1]) || count, title, year: label?.match(/\((\d{4})\)$/)?.[1], reason: match[3].trim() })
  }
  flush()
  return blocks
}

export function indexTitles(items: Meta[]) {
  const index = new Map<string, Map<string, Meta>>()
  for (const item of items) {
    const name = normalize(item.name)
    if (!name) continue
    const matches = index.get(name) ?? new Map<string, Meta>()
    const key = collectionKey(item)
    if (!matches.has(key) || item.poster) matches.set(key, item)
    index.set(name, matches)
  }
  return index
}

export function localTitle(index: ReturnType<typeof indexTitles>, pick: Suggestion) {
  const matches = [...(index.get(normalize(pick.title))?.values() ?? [])]
  const candidates = pick.year ? matches.filter(m => m.releaseInfo?.match(/\d{4}/)?.[0] === pick.year) : matches
  return candidates.length === 1 ? candidates[0] : undefined
}

export function spokenReply(text: string) {
  return replyBlocks(text).map(part => typeof part === 'string' ? part : part.title + '. ' + part.reason)
    .join('\n').replace(/\*\*/g, '').slice(0, 3800)
}

export function preferredVoice(voices: SpeechSynthesisVoice[], language: string) {
  const base = language.split('-')[0].toLowerCase()
  const score = (voice: SpeechSynthesisVoice) => {
    const natural = /natural|neural|premium|enhanced|multilingual/i.test(voice.name)
    return (natural ? 8 : 0) + (voice.lang.toLowerCase() === language.toLowerCase() ? 4 : 0) + (voice.default ? 2 : 0)
  }
  return voices.filter(v => v.localService && v.lang.split(/[-_]/)[0].toLowerCase() === base)
    .sort((a,b) => score(b) - score(a))[0]
}
