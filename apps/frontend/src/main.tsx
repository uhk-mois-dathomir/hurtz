import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import { App } from './app/App';
import { LanguageProvider } from './shared/i18n/language';
import { synchronizeSessionTabs } from './shared/auth/session-sync';
import './styles.css';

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
    <LanguageProvider><QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider></LanguageProvider>
  </StrictMode>,
);
