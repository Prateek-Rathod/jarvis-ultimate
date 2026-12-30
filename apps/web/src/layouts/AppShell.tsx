import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Brain,
  Bot,
  ChevronDown,
  CheckSquare,
  Home,
  LayoutDashboard,
  LogOut,
  Mic,
  Menu,
  Rocket,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { cancelSpeech } from "../lib/speechControls";
import {
  getAssistantStatus,
  subscribeToAssistantStatus,
  type AssistantStatus,
} from "../lib/assistantStatus";
import type { User, UserPreferences } from "../types";

const navigation = [
  { label: "Overview", to: "/", icon: LayoutDashboard },
  { label: "Voice", to: "/voice", icon: Mic },
  { label: "Tasks", to: "/tasks", icon: CheckSquare },
  { label: "Memory", to: "/memory", icon: Brain },
];
const pageNames: Record<string, string> = {
  "/": "Overview",
  "/voice": "Voice Assistant",
  "/tasks": "Tasks",
  "/agent": "Agent Mode",
  "/memory": "Memory",
  "/settings": "Settings",
};
const commands = [
  { label: "Open dashboard", path: "/", keywords: "home overview dashboard" },
  {
    label: "Talk to JARVIS",
    path: "/voice",
    keywords: "chat conversation ask microphone speak voice",
  },
  { label: "View tasks", path: "/tasks", keywords: "todo productivity" },
  { label: "Open memory", path: "/memory", keywords: "saved details personalization" },
  { label: "Open Agent Mode", path: "/agent", keywords: "premium automation actions execute" },
  { label: "Open settings", path: "/settings", keywords: "preferences voice theme speech" },
  { label: "Create a task", path: "/tasks", keywords: "new add task" },
];

export function AppShell({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [signOutError, setSignOutError] = useState("");
  const assistantStatus = useSyncExternalStore(
    subscribeToAssistantStatus,
    getAssistantStatus,
    getAssistantStatus,
  );
  const queryClient = useQueryClient();
  const preferencesQuery = useQuery({
    queryKey: ["preferences"],
    queryFn: () => apiRequest<UserPreferences>("/api/v1/preferences"),
  });
  const location = useLocation();
  const navigate = useNavigate();
  const filteredCommands = useMemo(() => {
    const query = commandQuery.trim().toLowerCase();
    return commands.filter(
      (command) => !query || `${command.label} ${command.keywords}`.includes(query),
    );
  }, [commandQuery]);

  useEffect(() => {
    if (preferencesQuery.data?.autoSpeak === false) cancelSpeech(window.speechSynthesis);
  }, [preferencesQuery.data?.autoSpeak]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
      if (event.key === "Escape") {
        setCommandOpen(false);
        setMenuOpen(false);
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  async function signOut() {
    try {
      await apiRequest("/api/v1/auth/logout", { method: "POST" });
      queryClient.clear();
      onSignOut();
    } catch {
      setSignOutError("Could not sign out. Check your connection and try again.");
    }
  }

  function runCommand(path: string) {
    navigate(path);
    setCommandOpen(false);
    setCommandQuery("");
  }

  return (
    <div className="app-frame">
      {sidebarOpen && (
        <button
          aria-label="Close navigation"
          className="mobile-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <Bot size={34} strokeWidth={1.6} />
          </div>
          <span className="brand-name">JARVIS</span>
          <span className="brand-light">U L T I M A T E</span>
          <button
            className="mobile-close icon-button"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
          >
            ×
          </button>
        </div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map(({ label, to, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) => `nav-item ${isActive ? "nav-item-active" : ""}`}
            >
              <Icon size={17} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom-links">
          <NavLink
            to="/settings"
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              `nav-item sidebar-settings-link ${isActive ? "nav-item-active" : ""}`
            }
          >
            <Settings size={17} strokeWidth={1.8} />
            <span>Settings</span>
          </NavLink>
          {signOutError && (
            <p className="sidebar-signout-error" role="alert">
              {signOutError}
            </p>
          )}
          <button className="sidebar-logout" type="button" onClick={() => void signOut()}>
            <LogOut size={15} /> Logout
          </button>
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-waveform" aria-hidden="true">
            {[8, 15, 11, 20, 12, 17, 7, 14, 9, 18, 11, 6].map((height, index) => (
              <i key={index} style={{ height }} />
            ))}
          </div>
          <span className="sidebar-tagline">
            YOUR PERSONAL
            <br />
            AI ASSISTANT
          </span>
        </div>
      </aside>
      <main className={`main-area ${location.pathname === "/voice" ? "main-area-chat" : ""}`}>
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            aria-label="Open navigation"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu size={19} />
          </button>
          <div className="breadcrumb">
            <Link to="/" className="breadcrumb-home" aria-label="Overview">
              <Home size={18} fill="currentColor" />
            </Link>
            <span>Workspace</span>
            <span className="breadcrumb-separator">/</span>
            <strong>{pageNames[location.pathname] ?? "Workspace"}</strong>
          </div>
          <div className="topbar-actions">
            <button
              className="global-search"
              onClick={() => setCommandOpen(true)}
              aria-label="Open command palette"
            >
              <Search size={15} />
              <span>Search anything...</span>
              <kbd>Ctrl / ⌘ K</kbd>
            </button>
            <div className="topbar-divider" />
            <span className="connection-label">
              <i className="secure-session-dot" aria-hidden="true" /> Secure Session
            </span>
            <div className="topbar-profile">
              {menuOpen && (
                <div className="profile-menu">
                  <div className="profile-menu-user">
                    <strong>{user.displayName}</strong>
                    <span>{user.email}</span>
                  </div>
                  {signOutError && (
                    <p className="profile-error" role="alert">
                      {signOutError}
                    </p>
                  )}
                  <button onClick={() => void signOut()}>
                    <LogOut size={15} /> Sign out
                  </button>
                </div>
              )}
              <button
                className="profile-button"
                onClick={() => setMenuOpen((open) => !open)}
                aria-expanded={menuOpen}
                aria-label={`Profile menu for ${user.displayName}`}
              >
                <span className="avatar">{user.displayName.slice(0, 1).toUpperCase()}</span>
                <span className="profile-copy">
                  <strong>{user.displayName}</strong>
                  <small>Personal workspace</small>
                </span>
                <ChevronDown size={15} className="profile-chevron" />
              </button>
            </div>
          </div>
        </header>
        <div className="page-content">
          <Outlet />
        </div>
        <AssistantStatusBar status={assistantStatus} />
      </main>
      {commandOpen && (
        <div
          className="command-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCommandOpen(false);
          }}
        >
          <section
            className="command-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="command-title"
          >
            <h2 id="command-title" className="sr-only">
              Command palette
            </h2>
            <div className="command-search">
              <Search size={17} />
              <input
                autoFocus
                value={commandQuery}
                onChange={(event) => setCommandQuery(event.target.value)}
                placeholder="Search commands and pages…"
                aria-label="Search commands"
              />
              <kbd>ESC</kbd>
              <button
                className="icon-button"
                onClick={() => setCommandOpen(false)}
                aria-label="Close command palette"
              >
                <X size={16} />
              </button>
            </div>
            <div className="command-list">
              {filteredCommands.length ? (
                filteredCommands.map((command) => (
                  <button key={command.label} onClick={() => runCommand(command.path)}>
                    <span>
                      <Sparkles size={15} />
                    </span>
                    <strong>{command.label}</strong>
                    <ArrowRightIcon />
                  </button>
                ))
              ) : (
                <p>No matching commands.</p>
              )}
            </div>
            <footer>
              <span>Ctrl / ⌘ K to toggle</span>
              <span>JARVIS WORKSPACE</span>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}

const assistantStatusCopy: Record<AssistantStatus, string> = {
  ready: "JARVIS is ready to assist you.",
  standby: "JARVIS is waiting for your wake phrase.",
  requesting_permission: "JARVIS is waiting for microphone permission.",
  listening: "JARVIS is listening.",
  processing: "JARVIS is working on your request.",
  executing: "JARVIS is carrying out an action.",
  speaking: "JARVIS is speaking.",
  error: "JARVIS needs attention.",
};

const assistantStatusHint: Record<AssistantStatus, string> = {
  ready: "Just speak or click to get started!",
  standby: "JARVIS is waiting for your wake phrase.",
  requesting_permission: "Allow microphone access in your browser.",
  listening: "JARVIS is listening to your microphone.",
  processing: "JARVIS is working on your request.",
  executing: "JARVIS is carrying out an action.",
  speaking: "JARVIS is speaking a response.",
  error: "Open the assistant to review the error.",
};

function AssistantStatusBar({ status }: { status: AssistantStatus }) {
  return (
    <div
      className={`assistant-status-bar assistant-status-${status}`}
      role="status"
      aria-live="polite"
    >
      <span className="assistant-status-icon">
        <Rocket size={24} fill="currentColor" />
      </span>
      <div className="assistant-status-copy">
        <strong>{assistantStatusCopy[status]}</strong>
        <span>
          {status === "ready" ? (
            <Link to="/voice">{assistantStatusHint[status]}</Link>
          ) : (
            assistantStatusHint[status]
          )}
        </span>
      </div>
      <div className="assistant-status-wave" aria-hidden="true">
        {[8, 13, 19, 11, 16, 8, 20, 12, 17, 9, 14, 7].map((height, index) => (
          <i key={index} style={{ height }} />
        ))}
      </div>
    </div>
  );
}

function ArrowRightIcon() {
  return (
    <span className="command-arrow" aria-hidden="true">
      ↵
    </span>
  );
}
