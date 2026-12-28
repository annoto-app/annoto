import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/annoto/styles.css'
import './styles/app.css'
import './styles/home.css'
import './styles/connect-ai.css'
import './styles/calendars.css'
import './styles/recording.css'
import './styles/settings.css'
import './styles/types.css'
import './styles/onboarding.css'
import './styles/export.css'
import './styles/trash.css'
import './styles/toast.css'
import './styles/history.css'
import './styles/import.css'
import './styles/review.css'
import './styles/peek.css'
import './styles/viewer.css'
import './styles/updates.css'
import './styles/selection.css'
import './styles/phone.css' // last: it overrides the others
import './lib/inputModality' // <html data-input>: menus keep their entrance for the pointer
import { keepForOffline } from './lib/offline/offline'
import App from './App.tsx'
import { Tooltips } from './components/ui/Tooltip'

// macOS draws the window with an overlay title bar (tauri.conf titleBarStyle): CSS keeps room for the traffic lights.
// "Macintosh", not "Mac": a phone's browser says "like Mac OS X" and has none.
if (/Macintosh/.test(navigator.userAgent)) document.documentElement.dataset.platform = 'mac'

// Dev-only browser preview with synthetic data (src/preview/); a build never includes it.
const preview = import.meta.env.DEV && new URLSearchParams(location.search).has('preview')
  ? import('./preview/appPreview').then((m) => m.installAppPreview())
  : Promise.resolve()

void preview.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Tooltips />
  </StrictMode>,
))
keepForOffline()
