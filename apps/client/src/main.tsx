import React from 'react'
import { installDiagnostics } from './diagnostics'
installDiagnostics()
import { createRoot } from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './error-boundary'
import { DesktopShell } from './desktop'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/cormorant-garamond/latin-400.css'
import '@fontsource-variable/dm-sans'
import '@fontsource/barlow-condensed/latin-800.css'
import '@fontsource/barlow-condensed/latin-ext-800.css'
import './cinema.css'
import './neumorphic.css'
import './refinements.css'
import './feature-detail.css'
import './home-navigation.css'
import './catalog-navigation.css'
import './primio-next.css'
import './recommendations.css'
import { installRailDrag } from './rail-drag'
import { trackInput } from './motion'
trackInput()
installRailDrag()
// Keep the native WebView menu out of the app, including portalled dialogs.
document.addEventListener('contextmenu', event => {
  event.preventDefault()
  if (event.button === 2 && (event as PointerEvent).pointerType !== 'touch') event.stopPropagation()
}, true)
import { androidBuild, isAndroid } from './platform'
import { loadLocale } from './i18n'
import { prepareOpening } from './opening'
prepareOpening()
// Start the likely dictionary while the platform restores the active profile.
// Only the profile may select a language. French needs no dictionary.
if (navigator.language.startsWith('en')) void loadLocale('en').catch(()=>{})
const Shell = androidBuild ? React.Fragment : DesktopShell
if (isAndroid()) {
  document.documentElement.classList.add('native-android')
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover')
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Shell>
      <ErrorBoundary><App /></ErrorBoundary>
    </Shell>
  </React.StrictMode>,
)
