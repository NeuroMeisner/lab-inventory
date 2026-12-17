import React from 'react'
import ReactDOM from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { useOutboxStore, startOutboxTimer } from './store/outbox'
import { initKeycloak } from './utils/keycloak'
import { useAuthStore } from './store/auth'
import { installCrashGuard } from './utils/crashGuard'

registerSW({ immediate: true })

async function bootstrap() {
  try {
    const authenticated = await initKeycloak()
    if (authenticated) await useAuthStore.getState().init()
  } catch (error) {
    console.error('Auth bootstrap failed', error)
  }
  installCrashGuard()
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )

  startOutboxTimer()
  useOutboxStore.getState().flush()
  window.addEventListener('online', () => useOutboxStore.getState().flush())
}

bootstrap()