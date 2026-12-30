import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link } from "react-router-dom";

interface AgentModeErrorBoundaryProps {
  children: ReactNode;
}

interface AgentModeErrorBoundaryState {
  failed: boolean;
}

export class AgentModeErrorBoundary extends Component<
  AgentModeErrorBoundaryProps,
  AgentModeErrorBoundaryState
> {
  state: AgentModeErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): AgentModeErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Agent Mode render failed", {
      name: error.name,
      message: error.message,
      componentStack: info.componentStack,
    });
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;

    return (
      <main className="agent-mode-error-screen" role="alert">
        <h1>Agent Mode stopped unexpectedly</h1>
        <p>Your session is still safe. Reload Agent Mode to restore the current interface.</p>
        <div>
          <button type="button" onClick={() => window.location.reload()}>
            Reload Agent Mode
          </button>
          <Link to="/">Back to Dashboard</Link>
        </div>
      </main>
    );
  }
}
