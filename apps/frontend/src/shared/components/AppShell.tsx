import { NavLink, Outlet } from 'react-router-dom';

export function AppShell() {
  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink className="brand" to="/">
          HURTZ
        </NavLink>
        <nav className="nav-links" aria-label="Main navigation">
          <NavLink to="/">Cars</NavLink>
          <NavLink to="/reservations">My reservations</NavLink>
          <NavLink to="/account">Account</NavLink>
          <NavLink to="/admin" end>
            Dashboard
          </NavLink>
          <NavLink to="/admin/reservations">Bookings</NavLink>
          <NavLink to="/admin/fleet">Fleet</NavLink>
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
