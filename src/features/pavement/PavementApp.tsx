import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RequirePermission } from "../auth/Access";
import { PERMISSIONS } from "../auth/permissions";
import { AppShell } from "./components/AppShell";
import { AuthProvider } from "./lib/auth";
import { ConditionMap } from "./pages/ConditionMap";
import { ConditionSummary } from "./pages/ConditionSummary";
import { Needs } from "./pages/Needs";
import { HdmPriority } from "./pages/HdmPriority";
import { Programme } from "./pages/Programme";
import { Policy } from "./pages/Policy";
import { Inventory } from "./pages/Inventory";
import "./pms.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5 * 60_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

/** Pavement management screens, hosted inside the LRS PMS tab. */
export default function PavementApp() {
  return (
    <div className="pms">
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter>
            <Routes>
              <Route element={<AppShell />}>
                <Route index element={<RequirePermission permission={PERMISSIONS.pmsCondition} name="Condition map"><ConditionMap /></RequirePermission>} />
                <Route path="summary" element={<RequirePermission permission={PERMISSIONS.pmsSummary} name="Condition summary"><ConditionSummary /></RequirePermission>} />
                <Route path="assessment" element={<Navigate to="/" replace />} />
                <Route path="needs" element={<RequirePermission permission={PERMISSIONS.pmsNeeds} name="Needs"><Needs /></RequirePermission>} />
                <Route path="hdm4" element={<RequirePermission permission={PERMISSIONS.pmsHdm} name="HDM-4 priority"><HdmPriority /></RequirePermission>} />
                <Route path="programme" element={<RequirePermission permission={PERMISSIONS.pmsProgramme} name="Programme"><Programme /></RequirePermission>} />
                <Route path="policy" element={<RequirePermission permission={PERMISSIONS.pmsPolicy} name="Policy and costs"><Policy /></RequirePermission>} />
                <Route path="inventory" element={<RequirePermission permission={PERMISSIONS.pmsInventory} name="Inventory and outputs"><Inventory /></RequirePermission>} />
                <Route
                  path="*"
                  element={
                    <main className="page">
                      <div className="state card">
                        <h2>Not found</h2>
                        <p>There is no such screen.</p>
                      </div>
                    </main>
                  }
                />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    </div>
  );
}
