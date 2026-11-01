import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';

import { useCurrentUser } from '../auth/useCurrentUser';
import { useLanguage } from '../i18n/language';
import { useT } from '../i18n/translate';

const MAIN_CONTENT_ID = 'main-content';

export function AppShell() {
  const userQuery = useCurrentUser();
  const { language, setLanguage, t } = useLanguage();
  const tr = useT();
  const location = useLocation();
  const user = userQuery.data;
  const isAdmin = user?.role === 'ADMIN';
  const [isMenuOpen, setMenuOpen] = useState(false);

  // Navigating is the end of the menu's job; the route change closes it.
  useEffect(() => setMenuOpen(false), [location.pathname]);

  return (
    <div className="app-shell">
      <a className="skip-link" href={`#${MAIN_CONTENT_ID}`}>
        {tr('Skip to content')}
      </a>
      <header className="topbar">
        <NavLink className="brand" to="/">
          HURTZ
        </NavLink>
        <button
          className="nav-toggle"
          type="button"
          aria-expanded={isMenuOpen}
          aria-controls="main-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {isMenuOpen ? tr('Close') : tr('Menu')}
        </button>
        <nav
          id="main-navigation"
          className={isMenuOpen ? 'nav-links is-open' : 'nav-links'}
          aria-label={t('navigation')}
        >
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
              <span className="nav-group-label">{tr('Administration')}</span>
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
      </header>
      <main className="page-container" id={MAIN_CONTENT_ID}>
        <Outlet />
      </main>
    </div>
  );
}
