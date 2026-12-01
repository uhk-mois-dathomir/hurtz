import { NavLink, Outlet, useLocation } from 'react-router-dom';

import { useCurrentUser } from '../auth/useCurrentUser';
import { useLanguage } from '../i18n/language';
import { useT } from '../i18n/translate';

/** The customer-facing sections, few enough to live in the header bar. */
function PrimaryNavigation() {
  const userQuery = useCurrentUser();
  const { t } = useLanguage();
  const tr = useT();
  const isSignedIn = userQuery.data !== undefined;
  const isAdmin = userQuery.data?.role === 'ADMIN';

  return (
    <nav className="header-nav wa-cluster wa-gap-l" aria-label={t('navigation')}>
      <NavLink className="nav-link" to="/about">
        {tr('Home')}
      </NavLink>
      <NavLink className="nav-link" to="/" end>
        {t('cars')}
      </NavLink>
      {isSignedIn && (
        <NavLink className="nav-link" to="/reservations">
          {t('reservations')}
        </NavLink>
      )}
      {isSignedIn && !isAdmin && (
        <NavLink className="nav-link" to="/profile">
          {t('profile')}
        </NavLink>
      )}
    </nav>
  );
}

/**
 * The administration sections. `<wa-page>` renders this slot as a persistent
 * sidebar on desktop and moves the same copy into its drawer on mobile, so it
 * is written once and never duplicated into the header.
 */
function AdminNavigation() {
  const { t } = useLanguage();
  const tr = useT();

  return (
    <nav className="sidebar-nav" aria-label={tr('Administration')}>
      <p className="sidebar-nav-label">{tr('Administration')}</p>
      <NavLink className="sidebar-link" to="/admin" end data-drawer="close">
        <wa-icon name="gauge"></wa-icon>
        {t('dashboard')}
      </NavLink>
      <NavLink className="sidebar-link" to="/admin/reservations" data-drawer="close">
        <wa-icon name="calendar-days"></wa-icon>
        {t('bookings')}
      </NavLink>
      <NavLink className="sidebar-link" to="/admin/customers" data-drawer="close">
        <wa-icon name="users"></wa-icon>
        {tr('Customers')}
      </NavLink>
      <NavLink className="sidebar-link" to="/admin/overdue" data-drawer="close">
        <wa-icon name="clock"></wa-icon>
        {t('overdue')}
      </NavLink>
      <NavLink className="sidebar-link" to="/admin/calendar" data-drawer="close">
        <wa-icon name="calendar-week"></wa-icon>
        {tr('Fleet occupancy')}
      </NavLink>
      <NavLink className="sidebar-link" to="/admin/fleet" data-drawer="close">
        <wa-icon name="car-side"></wa-icon>
        {t('fleet')}
      </NavLink>
      <NavLink className="sidebar-link" to="/admin/branches" data-drawer="close">
        <wa-icon name="location-dot"></wa-icon>
        {t('branches')}
      </NavLink>
      <NavLink className="sidebar-link" to="/admin/audit" data-drawer="close">
        <wa-icon name="clipboard-list"></wa-icon>
        {t('audit')}
      </NavLink>
    </nav>
  );
}

function LanguageSwitch() {
  const { language, setLanguage } = useLanguage();
  return (
    <select
      className="language-switch wa-size-s"
      aria-label="Language / Jazyk"
      value={language}
      onChange={(event) => setLanguage(event.target.value === 'en' ? 'en' : 'cs')}
    >
      <option value="cs">Čeština</option>
      <option value="en">English</option>
    </select>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  const isWorkspace = !/^\/about\/?$/i.test(pathname);
  const userQuery = useCurrentUser();
  const { t } = useLanguage();
  const tr = useT();
  const user = userQuery.data;
  const isAdmin = user?.role === 'ADMIN';

  return (
    <wa-page
      className={[isAdmin ? 'has-sidebar' : '', isWorkspace ? 'content-workspace' : '']
        .filter(Boolean)
        .join(' ')}
    >
      <span slot="skip-to-content">{tr('Skip to content')}</span>

      <header slot="header" className="app-header">
        {/* The toggle opens the navigation drawer, which only administrators have. */}
        {isAdmin && (
          <button
            className="wa-plain wa-neutral nav-toggle"
            type="button"
            data-toggle-nav
            aria-label={tr('Menu')}
          >
            <wa-icon name="bars"></wa-icon>
          </button>
        )}
        <NavLink className="brand wa-cluster wa-gap-2xs" to="/about">
          <wa-icon name="car-side"></wa-icon>
          HURTZ
        </NavLink>
        <PrimaryNavigation />
        <div className="wa-cluster wa-gap-s">
          <LanguageSwitch />
          <NavLink className="account-link wa-cluster wa-gap-2xs" to="/account">
            <wa-icon name="circle-user"></wa-icon>
            <span>{user === undefined ? t('signIn') : user.fullName}</span>
          </NavLink>
        </div>
      </header>

      {isAdmin && (
        <div slot="navigation">
          <AdminNavigation />
        </div>
      )}

      <main>
        <div className="page-container">
          <Outlet />
        </div>
      </main>
      <footer slot="footer" className="app-footer wa-split">
        <NavLink className="brand" to="/about">
          HURTZ<span className="brand-dot">.</span>
        </NavLink>
        <span className="muted">{tr('Your next journey starts here.')}</span>
        <NavLink to="/about#branches">{t('branches')}</NavLink>
      </footer>
    </wa-page>
  );
}
