import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import { ApplicationErrorBoundary } from './shared/components/ApplicationErrorBoundary';
import { App } from './app/App';
import './shared/webawesome/webawesome';
import { synchronizeSessionTabs } from './shared/auth/session-sync';
import { currentLanguage, persistLanguage } from './shared/i18n/language-store';
import './theme.css';
import './styles.css';

persistLanguage(currentLanguage());

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

const root = document.getElementById('root');
if (root === null) {
  throw new Error('Root element not found');
}

const stopSessionSync = synchronizeSessionTabs(queryClient);
if (import.meta.hot) import.meta.hot.dispose(stopSessionSync);

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ApplicationErrorBoundary>
          <App />
        </ApplicationErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
