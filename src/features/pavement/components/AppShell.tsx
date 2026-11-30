import { NavLink, Outlet } from "react-router-dom";

/** A tab marked hidden is left out of the menu; its page and route stay in place. */
export const TABS: {
  to: string;
  label: string;
  end?: boolean;
  hidden?: boolean;
}[] = [
  { to: "/", label: "Condition map", end: true },
  { to: "/summary", label: "Condition summary" },
  { to: "/needs", label: "Needs" },
  { to: "/programme", label: "Programme" },
  { to: "/policy", label: "Policy and costs" },
  { to: "/inventory", label: "Inventory and outputs" },
];

/** Pavement sections — host app already provides brand, theme, and sign-out. */
export function AppShell() {
  return (
    <>
      <nav className="pms-nav" aria-label="Pavement sections">
        {TABS.filter((t) => !t.hidden).map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end}>
            {t.label}
          </NavLink>
        ))}
      </nav>
      <div className="pms-scroll">
        <Outlet />
      </div>
    </>
  );
}
