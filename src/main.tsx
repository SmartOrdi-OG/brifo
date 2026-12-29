import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { LanguageProvider } from './context/LanguageContext'
import { DataProvider } from './context/DataContext'
import { ThemeProvider } from './context/ThemeContext'
import { AuthProvider } from './context/AuthContext'
import { SubscriptionProvider } from './context/SubscriptionContext'
import { TelegramChrome } from './components/TelegramChrome'
import { ErrorBoundary } from './components/ErrorBoundary'
import { enableServiceWorkerAutoReload } from './lib/swAutoReload'
import { installErrorReporting } from './lib/reportError'
import { installNativeApiBase } from './lib/native'
import { installNativeAuthCallback, installSocialReferralRedeem } from './lib/socialAuth'

// First of all: in the iOS app, relative /api/ calls must reach the real
// backend before anything (error reporting included) makes one.
installNativeApiBase()

// iOS app: Google sign-in comes back through a custom-scheme link.
installNativeAuthCallback()
installSocialReferralRedeem()

// Before the first render, so a fault during start-up is reported too — that
// is the one that takes the screen blank with nothing on it to report from.
installErrorReporting()

enableServiceWorkerAutoReload()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Outside every provider: a provider is as able to throw as a screen is,
        and a boundary inside them could not catch that. */}
    <ErrorBoundary>
      <BrowserRouter>
        <ThemeProvider>
          {/* Above the gates on purpose — see TelegramChrome's own note. */}
          <TelegramChrome />
          <LanguageProvider>
            <AuthProvider>
              <SubscriptionProvider>
                <DataProvider>
                  <App />
                </DataProvider>
              </SubscriptionProvider>
            </AuthProvider>
          </LanguageProvider>
        </ThemeProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)
