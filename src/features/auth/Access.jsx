import { cloneElement, isValidElement, useEffect, useMemo } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { appPages } from "../../app/routes";
import { useAuth } from "./AuthContext";
import { useCan, useModuleAccess, usePermission } from "./usePermission";

export function AccessDenied({ name = "this section" }) {
  return (
    <div className="access-denied" role="status">
      <h2>No access</h2>
      <p>Your account cannot open {name}. Ask an administrator if you need it.</p>
    </div>
  );
}

/** Renders children only when the account has the permission. */
export function Can({ permission, anyOf, fallback = null, children }) {
  const can = useCan();
  const allowed = permission ? can(permission) : (anyOf || []).some((code) => can(code));
  if (!allowed) return fallback;
  return children;
}

/**
 * Disables one button when the permission is missing.
 * The control stays visible so the layout does not jump.
 */
export function Permit({ permission, children }) {
  const allowed = usePermission(permission);
  if (!isValidElement(children)) return children;
  if (allowed) return children;
  return cloneElement(children, {
    disabled: true,
    title: "You do not have permission for this action.",
    onClick: (event) => {
      event.preventDefault();
    },
  });
}

/** Blocks a whole module when its page permission is missing. */
export function ModuleGate({ module, children }) {
  const { ready } = useAuth();
  const allowed = useModuleAccess(module);
  const page = appPages.find((item) => item.id === module);
  if (!ready) return null;
  if (!allowed) return <AccessDenied name={page?.name || "this module"} />;
  return children;
}

/** Blocks one routed screen. Use this as the route element. */
export function RequirePermission({ permission, name, children }) {
  const { ready } = useAuth();
  const allowed = usePermission(permission);
  if (!ready) return null;
  if (!allowed) return <AccessDenied name={name} />;
  return children;
}

/** Sidebar-style links for the tabs the account is allowed to open. */
export function PermissionNav({ tabs, className, label }) {
  const can = useCan();
  const location = useLocation();
  const navigate = useNavigate();
  const visible = useMemo(
    () => tabs.filter((tab) => !tab.hidden && can(tab.permission)),
    [tabs, can],
  );

  useEffect(() => {
    const current = tabs.find((tab) => location.pathname === tab.to);
    if (current && !current.hidden && can(current.permission)) return;
    const next = visible[0];
    if (next && location.pathname !== next.to) navigate(next.to, { replace: true });
  }, [can, location.pathname, navigate, tabs, visible]);

  return (
    <nav className={className} aria-label={label}>
      {visible.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={tab.end}>
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
