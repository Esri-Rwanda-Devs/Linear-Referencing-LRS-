import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppShell } from "./components/AppShell";
import { AuthProvider } from "./lib/auth";
import { ConditionMap } from "./pages/ConditionMap";
import { ConditionSummary } from "./pages/ConditionSummary";
import { Needs } from "./pages/Needs";
import { Programme } from "./pages/Programme";
import { Policy } from "./pages/Policy";
import { Inventory } from "./pages/Inventory";
import "./pms.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5 * 60_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

/** Pavement management screens, hosted inside the LRS PMS tab (shared portal login). */
export default function PavementApp() {
  return (
    <div className="pms">
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter>
            <Routes>
              <Route element={<AppShell />}>
                <Route index element={<ConditionMap />} />
                <Route path="summary" element={<ConditionSummary />} />
                <Route path="assessment" element={<Navigate to="/" replace />} />
                <Route path="needs" element={<Needs />} />
                <Route path="programme" element={<Programme />} />
                <Route path="policy" element={<Policy />} />
                <Route path="inventory" element={<Inventory />} />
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
