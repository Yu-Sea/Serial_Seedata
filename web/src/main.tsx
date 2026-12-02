import '@fontsource-variable/manrope'
import '@fontsource-variable/newsreader'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppProvider } from './app/AppContext'
import './styles/index.css'

const ua = navigator.userAgent
const armLinux = /Linux/i.test(ua) && (/aarch64|arm64/i.test(ua) || navigator.hardwareConcurrency <= 8)
document.documentElement.dataset.lowPower = armLinux ? '1' : '0'

const root = document.getElementById('root')
if (!root) throw new Error('Root element missing')

createRoot(root).render(
  <AppProvider>
    <App />
  </AppProvider>,
)
