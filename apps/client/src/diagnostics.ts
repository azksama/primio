import { api } from './platform'
import { version } from '../package.json'
export function redactDiagnostic(value: string) {
  return value
    .slice(0, 32768)
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[URL]')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[EMAIL]')
    .replace(/\b(Bearer|Basic)\s+[^\s"']+/gi, '$1 [REDACTED]')
    .replace(
      /((?:access.?token|refresh.?token|token|password|secret|api.?key|auth.?key)["']?\s*[=:]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}]+)/gi,
      '$1[REDACTED]',
    )
    .replace(/(?:[A-Z]:\\|\/data\/|\/storage\/|\/home\/|\/Users\/)[^\s"']+/g, '[PATH]')
}
export type Diagnostic = { id: string; time: number; kind: string; detail: string }
const key = 'primio-diagnostics-v1'
export function diagnostics(): Diagnostic[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]').slice(-20)
  } catch {
    return []
  }
}
const resizeNotice = 'ResizeObserver loop completed with undelivered notifications.'

function reportDetail(native: string, entries: Diagnostic[]) {
  return redactDiagnostic(
    [native, ...entries.slice(-3).map(d => `${d.time} · ${d.kind}\n${d.detail}`)]
      .filter(Boolean)
      .join('\n\n'),
  )
}

async function reportId(detail: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(detail))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

export async function pendingCrashReport(native: string, entries: Diagnostic[], reviewed: string | null) {
  const recent = entries.filter(d => d.kind === 'crash' || d.kind === 'javascript')
  // Keep the browser's layout notice in manual diagnostics. It does not
  // indicate a shutdown and must not displace a real error in the last three.
  const relevant = recent.filter(d => d.kind !== 'javascript' || d.detail !== resizeNotice)
  const detail = reportDetail(native, relevant)
  if (!detail) return null
  const id = await reportId(detail)
  if (id === reviewed) return null
  // Respect an earlier decision on a report that also contained this notice.
  if (reviewed && relevant.length !== recent.length) {
    const previous = reportDetail(native, recent)
    if (previous !== detail && await reportId(previous) === reviewed) return null
  }
  return { id, detail }
}

export function recordDiagnostic(kind: string, error: unknown) {
  try {
    const detail = redactDiagnostic(
      error instanceof Error
        ? `${error.name}: ${error.message}\n${error.stack ?? ''}`
        : String(error),
    )
    localStorage.setItem(
      key,
      JSON.stringify(
        [
          ...diagnostics(),
          { id: crypto.randomUUID(), time: Date.now(), kind: kind.slice(0, 40), detail },
        ].slice(-20),
      ),
    )
  } catch {}
}
export function clearDiagnostics() {
  localStorage.removeItem(key)
}
export function installDiagnostics() {
  window.addEventListener('error', (e) => recordDiagnostic('javascript', e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => recordDiagnostic('promise', e.reason))
}
export async function sendDiagnostics(token: string, detail: string, kind: 'bug' | 'crash' = 'bug') {
  return api<{ id: string }>(
    '/account/diagnostics',
    'POST',
    {
      version,
      kind,
      platform: /Android/i.test(navigator.userAgent) ? 'android' : 'windows',
      detail: redactDiagnostic(detail),
    },
    token,
  )
}
