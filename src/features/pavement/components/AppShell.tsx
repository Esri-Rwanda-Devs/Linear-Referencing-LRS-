import { Outlet } from "react-router-dom";
import { PermissionNav } from "../../auth/Access";
import { PERMISSIONS } from "../../auth/permissions";

/** A tab marked hidden is left out of the menu; its page and route stay in place. */
export const TABS: {
  to: string;
  label: string;
  end?: boolean;
  hidden?: boolean;
  permission: string;
}[] = [
  { to: "/", label: "Condition map", end: true, permission: PERMISSIONS.pmsCondition },
  { to: "/summary", label: "Condition summary", permission: PERMISSIONS.pmsSummary },
  { to: "/needs", label: "Needs", permission: PERMISSIONS.pmsNeeds },
  { to: "/hdm4", label: "HDM-4 priority", permission: PERMISSIONS.pmsHdm },
  { to: "/programme", label: "Programme", permission: PERMISSIONS.pmsProgramme },
  { to: "/policy", label: "Policy and costs", permission: PERMISSIONS.pmsPolicy },
  { to: "/inventory", label: "Inventory and outputs", permission: PERMISSIONS.pmsInventory },
];

/** Pavement sections — host app already provides brand, theme, and sign-out. */
export function AppShell() {
  return (
    <>
      <PermissionNav tabs={TABS} className="pms-nav" label="Pavement sections" />
      <div className="pms-scroll">
        <Outlet />
      </div>
    </>
  );
}
