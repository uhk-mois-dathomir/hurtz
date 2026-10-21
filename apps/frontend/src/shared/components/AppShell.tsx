import { NavLink, Outlet } from 'react-router-dom';

import { useCurrentUser } from '../auth/useCurrentUser';

export function AppShell() {
  const userQuery = useCurrentUser();
  const user = userQuery.data;
  const isAdmin = user?.role === 'ADMIN';

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink className="brand" to="/">
          HURTZ
        </NavLink>
        <nav className="nav-links" aria-label="Main navigation">
          <NavLink to="/" end>
            Cars
          </NavLink>
          {user !== undefined && (
            <>
              <NavLink to="/reservations">My reservations</NavLink>
              {!isAdmin && <NavLink to="/profile">Driver profile</NavLink>}
            </>
          )}
          {isAdmin && (
            <>
              <NavLink to="/admin" end>
                Dashboard
              </NavLink>
              <NavLink to="/admin/reservations">Bookings</NavLink>
              <NavLink to="/admin/overdue">Overdue</NavLink>
              <NavLink to="/admin/fleet">Fleet</NavLink>
              <NavLink to="/admin/branches">Branches</NavLink>
              <NavLink to="/admin/audit">Audit</NavLink>
            </>
          )}
          <NavLink to="/account">{user === undefined ? 'Sign in' : 'Account'}</NavLink>
        </nav>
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
