import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { Route, Routes } from "react-router";

import { Layout } from "./components/Layout";
import { get, send, setCsrfToken, setUnauthorizedHandler } from "./lib/api";
import { AuthContext } from "./lib/auth";
import type { AuthState } from "./lib/types";
import { ActivityPage } from "./pages/Activity";
import { ClientPage } from "./pages/Client";
import { ClientsPage } from "./pages/Clients";
import { DashboardPage } from "./pages/Dashboard";
import { ImportPage } from "./pages/Import";
import { InvoicePage } from "./pages/Invoice";
import { InvoicesPage } from "./pages/Invoices";
import { LoginPage } from "./pages/Login";
import { NotFoundPage } from "./pages/NotFound";
import { ProfilePage } from "./pages/Profile";
import { RemindersPage } from "./pages/Reminders";
import { SettingsPage } from "./pages/Settings";

export function App() {
  const queryClient = useQueryClient();
  const auth = useQuery({
    queryKey: ["auth"],
    queryFn: async () => {
      const state = await get<AuthState>("/api/auth/state");
      setCsrfToken(state.csrf_token);
      return state;
    },
    staleTime: Infinity,
    retry: 2,
  });

  useEffect(() => {
    setUnauthorizedHandler(() => void queryClient.invalidateQueries({ queryKey: ["auth"] }));
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  const user = auth.data?.user;
  const value = useMemo(
    () =>
      user && auth.data
        ? {
            user,
            version: auth.data.version,
            signOut: async () => {
              try {
                await send("POST", "/api/auth/logout");
              } finally {
                setCsrfToken(null);
                queryClient.clear();
                await queryClient.invalidateQueries({ queryKey: ["auth"] });
              }
            },
          }
        : null,
    [user, auth.data, queryClient],
  );

  if (auth.isError) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div>
          <h1 className="text-[16px] font-semibold">InvoTrack is not reachable</h1>
          <p className="mt-1 text-ink-3">Check that the server is running, then reload this page.</p>
        </div>
      </div>
    );
  }
  if (!auth.data) return <div className="min-h-screen bg-canvas" />;
  if (!value) {
    return (
      <LoginPage
        setup={auth.data.setup_required}
        demo={auth.data.demo ?? null}
        onSignedIn={(state) => {
          setCsrfToken(state.csrf_token);
          queryClient.setQueryData(["auth"], state);
        }}
      />
    );
  }

  return (
    <AuthContext.Provider value={value}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="invoices/:id" element={<InvoicePage />} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="clients/:id" element={<ClientPage />} />
          <Route path="import" element={<ImportPage />} />
          <Route path="reminders" element={<RemindersPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </AuthContext.Provider>
  );
}
