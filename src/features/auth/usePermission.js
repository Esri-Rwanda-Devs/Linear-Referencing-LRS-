import { useCallback, useMemo } from "react";
import { appPages } from "../../app/routes";
import { useAuth } from "./AuthContext";
import { PERMISSIONS, allows } from "./permissions";

/** Returns a stable checker for the signed-in account. */
export function useCan() {
  const { user } = useAuth();
  const permissions = user?.permissions;
  return useCallback((code) => allows(permissions, code), [permissions]);
}

/** True when the account holds this permission. */
export function usePermission(code) {
  const can = useCan();
  return can(code);
}

/** True when the account holds at least one of the codes. */
export function useAnyPermission(codes) {
  const can = useCan();
  return codes.some((code) => can(code));
}

/** True when this sidebar module may open. False until the session is known. */
export function useModuleAccess(moduleId) {
  const { ready } = useAuth();
  const can = useCan();
  const page = appPages.find((item) => item.id === moduleId);
  if (!ready) return false;
  return Boolean(page && can(page.permission));
}

/** RRMS action flags used by the road-reserve screen. */
export function useRrmsAccess() {
  const can = useCan();
  return useMemo(
    () => ({
      read: can(PERMISSIONS.rrmsProjectsRead),
      writeProject: can(PERMISSIONS.rrmsProjectsWrite),
      writeScenario: can(PERMISSIONS.rrmsScenariosWrite),
      status: can(PERMISSIONS.rrmsParcelsStatus),
      deleteProof: can(PERMISSIONS.rrmsProofsDelete),
      ratesRead: can(PERMISSIONS.rrmsRatesRead),
      ratesWrite: can(PERMISSIONS.rrmsRatesWrite),
      exportReport: can(PERMISSIONS.rrmsReportsExport),
      proclamationsRead: can(PERMISSIONS.rrmsProclamationsRead),
      proclamationsWrite: can(PERMISSIONS.rrmsProclamationsWrite),
      owners: can(PERMISSIONS.rrmsOwnersRead),
    }),
    [can],
  );
}
