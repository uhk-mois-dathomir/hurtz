import { NavLink, Outlet } from 'react-router-dom';

import { useCurrentUser } from '../auth/useCurrentUser';
import { useLanguage } from '../i18n/language';
import { useT } from '../i18n/translate';

interface NavigationProps {
  /** Mobile links live inside the drawer and have to close it when followed. */
  readonly variant: 'header' | 'drawer';
}

/**
 * Written once and rendered twice on purpose: `<wa-page>` needs a copy in the
 * `navigation` slot to fill the mobile drawer, while the header bar carries the
 * desktop links. The stylesheet hides each copy in the other view.
 */
function Navigation({ variant }: NavigationProps) {
  const userQuery = useCurrentUser();
  const { t } = useLanguage();
  const tr = useT();
  const user = userQuery.data;
  const isAdmin = user?.role === 'ADMIN';
  const isDrawer = variant === 'drawer';
  const linkProps = isDrawer ? { 'data-drawer': 'close' } : {};

  return (
    <nav
      className={isDrawer ? 'drawer-nav wa-stack wa-gap-0' : 'header-nav wa-cluster wa-gap-l'}
      aria-label={t('navigation')}
    >
      <NavLink className="nav-link" to="/" end {...linkProps}>
        {t('cars')}
      </NavLink>
      {user !== undefined && (
        <>
          <NavLink className="nav-link" to="/reservations" {...linkProps}>
            {t('reservations')}
          </NavLink>
          {!isAdmin && (
            <NavLink className="nav-link" to="/profile" {...linkProps}>
              {t('profile')}
            </NavLink>
          )}
        </>
      )}
      {isAdmin && (
        <>
          {isDrawer && <span className="nav-group-label">{tr('Administration')}</span>}
          <NavLink className="nav-link" to="/admin" end {...linkProps}>
            {t('dashboard')}
          </NavLink>
          <NavLink className="nav-link" to="/admin/reservations" {...linkProps}>
            {t('bookings')}
          </NavLink>
          <NavLink className="nav-link" to="/admin/overdue" {...linkProps}>
            {t('overdue')}
          </NavLink>
          <NavLink className="nav-link" to="/admin/fleet" {...linkProps}>
            {t('fleet')}
          </NavLink>
          <NavLink className="nav-link" to="/admin/branches" {...linkProps}>
            {t('branches')}
          </NavLink>
          <NavLink className="nav-link" to="/admin/audit" {...linkProps}>
            {t('audit')}
          </NavLink>
        </>
      )}
      <NavLink className="nav-link" to="/account" {...linkProps}>
        {user === undefined ? t('signIn') : t('account')}
      </NavLink>
    </nav>
  );
}

function LanguageSwitch() {
  const { language, setLanguage } = useLanguage();
  return (
    <label className="language-switch wa-cluster wa-gap-2xs">
      <wa-icon name="globe" label="Language / Jazyk"></wa-icon>
      <select
        className="wa-size-s"
        aria-label="Language / Jazyk"
        value={language}
        onChange={(event) => setLanguage(event.target.value === 'en' ? 'en' : 'cs')}
      >
        <option value="cs">Čeština</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}

export function AppShell() {
  const tr = useT();

  return (
    <wa-page>
      <span slot="skip-to-content">{tr('Skip to content')}</span>

      <header slot="header" className="app-header wa-split">
        <NavLink className="brand wa-cluster wa-gap-2xs" to="/">
          <wa-icon name="car-side"></wa-icon>
          HURTZ
        </NavLink>
        <Navigation variant="header" />
        <div className="wa-cluster wa-gap-s">
          <LanguageSwitch />
          <button
            className="wa-plain wa-neutral"
            type="button"
            data-toggle-nav
            aria-label={tr('Menu')}
          >
            <wa-icon name="bars"></wa-icon>
          </button>
        </div>
      </header>

      <div slot="navigation">
        <Navigation variant="drawer" />
      </div>

      <main>
        <div className="page-container">
          <Outlet />
        </div>
      </main>
    </wa-page>
  );
}
