import { useEffect, useLayoutEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest, ApiError, setCsrfToken } from "./lib/api";
import {
  readStoredThemePreference,
  resolveThemePreference,
  saveStoredThemePreference,
} from "./lib/theme";
import { AuthScreen } from "./features/auth/AuthScreen";
import { AppShell } from "./layouts/AppShell";
import { DashboardPage } from "./features/dashboard/DashboardPage";
import { TasksPage } from "./features/tasks/TasksPage";
import { VoicePage } from "./features/voice/VoicePage";
import { MemoriesPage } from "./features/memory/MemoriesPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { AgentModePage } from "./features/agent/AgentModePage";
import { AgentModeErrorBoundary } from "./features/agent/AgentModeErrorBoundary";
import { SharedConversationPage } from "./features/assistant/SharedConversationPage";
import type { User, UserPreferences } from "./types";

type SessionResult = { user: User; csrfToken: string };

export default function App() {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [sessionUnavailableMessage, setSessionUnavailableMessage] = useState("");
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [storedThemePreference] = useState(() => readStoredThemePreference() ?? "system");
  const preferencesQuery = useQuery({
    queryKey: ["preferences"],
    queryFn: () => apiRequest<UserPreferences>("/api/v1/preferences"),
    enabled: user !== null,
  });
  const themePreference = preferencesQuery.data?.theme ?? storedThemePreference;

  useLayoutEffect(() => {
    const root = document.documentElement;
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const updateAppearance = () => {
      const theme = resolveThemePreference(themePreference, systemTheme.matches);
      root.dataset.theme = theme;
      root.dataset.reduceMotion = String(preferencesQuery.data?.reduceMotion ?? false);
      root.style.colorScheme = theme;
      const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (themeColor) themeColor.content = theme === "dark" ? "#0B1020" : "#F5F7FF";
    };

    updateAppearance();
    systemTheme.addEventListener("change", updateAppearance);
    return () => systemTheme.removeEventListener("change", updateAppearance);
  }, [preferencesQuery.data?.reduceMotion, themePreference]);

  useEffect(() => {
    saveStoredThemePreference(themePreference);
  }, [themePreference]);

  useEffect(() => {
    let active = true;
    apiRequest<SessionResult>("/api/v1/auth/session")
      .then((session) => {
        if (!active) return;
        setUser(session.user);
        setCsrfToken(session.csrfToken);
        setSessionUnavailable(false);
        setSessionUnavailableMessage("");
      })
      .catch((cause: unknown) => {
        if (active) {
          setUser(null);
          setCsrfToken(null);
          const unauthorized = cause instanceof ApiError && cause.status === 401;
          setSessionUnavailable(!unauthorized);
          setSessionUnavailableMessage(
            cause instanceof ApiError && cause.code === "API_CONFIG_INVALID"
              ? cause.message
              : "Could not reach the API. Check that it is running, then retry your session.",
          );
        }
      })
      .finally(() => {
        if (active) setSessionLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionAttempt]);

  if (sessionLoading || (user !== null && preferencesQuery.isLoading)) {
    return (
      <main className="startup-screen">
        <div className="loading-orb" />
        <p>Connecting to your workspace…</p>
      </main>
    );
  }

  if (sessionUnavailable) {
    return (
      <main className="startup-screen startup-error-screen" role="alert">
        <h1>JARVIS is temporarily unavailable</h1>
        <p>{sessionUnavailableMessage}</p>
        <button
          className="primary-button"
          type="button"
          onClick={() => {
            setSessionLoading(true);
            setSessionAttempt((attempt) => attempt + 1);
          }}
        >
          Retry connection
        </button>
      </main>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(session) => {
          setCsrfToken(session.csrfToken);
          setUser(session.user);
        }}
      />
    );
  }

  return (
    <Routes>
      <Route
        path="/agent"
        element={
          <AgentModeErrorBoundary>
            <AgentModePage />
          </AgentModeErrorBoundary>
        }
      />
      <Route path="/shared/:id" element={<SharedConversationPage />} />
      <Route
        element={
          <AppShell
            user={user}
            onSignOut={() => {
              queryClient.removeQueries({ queryKey: ["preferences"] });
              setCsrfToken(null);
              setUser(null);
            }}
          />
        }
      >
        <Route index element={<DashboardPage user={user} />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="voice" element={<VoicePage />} />
        <Route path="assistant" element={<Navigate to="/voice" replace />} />
        <Route path="memory" element={<MemoriesPage />} />
        <Route path="settings" element={<SettingsPage user={user} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
