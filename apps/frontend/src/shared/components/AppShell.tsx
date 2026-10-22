import { NavLink, Outlet } from 'react-router-dom';

import { useCurrentUser } from '../auth/useCurrentUser';
import { useLanguage } from '../i18n/language';

export function AppShell() {
  const userQuery = useCurrentUser();
  const { language, setLanguage, t } = useLanguage();
  const user = userQuery.data;
  const isAdmin = user?.role === 'ADMIN';

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink className="brand" to="/">
          HURTZ
        </NavLink>
        <nav className="nav-links" aria-label={t('navigation')}>
          <NavLink to="/" end>
            {t('cars')}
          </NavLink>
          {user !== undefined && (
            <>
              <NavLink to="/reservations">{t('reservations')}</NavLink>
              {!isAdmin && <NavLink to="/profile">{t('profile')}</NavLink>}
            </>
          )}
          {isAdmin && (
            <>
              <NavLink to="/admin" end>
                {t('dashboard')}
              </NavLink>
              <NavLink to="/admin/reservations">{t('bookings')}</NavLink>
              <NavLink to="/admin/overdue">{t('overdue')}</NavLink>
              <NavLink to="/admin/fleet">{t('fleet')}</NavLink>
              <NavLink to="/admin/branches">{t('branches')}</NavLink>
              <NavLink to="/admin/audit">{t('audit')}</NavLink>
            </>
          )}
          <NavLink to="/account">{user === undefined ? t('signIn') : t('account')}</NavLink>
        </nav>
        <label className="language-switch">
          🌐{' '}
          <select
            aria-label="Language / Jazyk"
            value={language}
            onChange={(event) => setLanguage(event.target.value === 'en' ? 'en' : 'cs')}
          >
            <option value="cs">Čeština</option>
            <option value="en">English</option>
          </select>
        </label>
        <div className="ai-badge" title="MCP tools are exposed by the backend at /mcp">
          MCP ready
        </div>
      </header>
      <main className="page-container">
        <Outlet />
      </main>
    </div>
  );
}
