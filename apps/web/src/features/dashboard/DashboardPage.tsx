import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarDays,
  Check,
  CheckSquare,
  Circle,
  List,
  Mic,
  MoreVertical,
  Plus,
  Sparkles,
  Star,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { Link } from "react-router-dom";
import { apiRequest } from "../../lib/api";
import { readAgentVoicePreferences } from "../../lib/voicePreferences";
import type { User } from "../../types";
import { greeting } from "./greeting";

interface DashboardSummary {
  openTasks: number;
  overdueTasks: number;
  highPriorityTasks: number;
  completedTasks: number;
  recentTasks: {
    id: string;
    title: string;
    priority: "low" | "medium" | "high";
    dueAt: string | null;
  }[];
}

export function DashboardPage({ user }: { user: User }) {
  const queryClient = useQueryClient();
  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: () => apiRequest<DashboardSummary>("/api/v1/dashboard/summary"),
  });
  const completeTask = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "completed" }),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      ]);
    },
  });
  const summary = summaryQuery.data;
  const wakePhrase = readAgentVoicePreferences().wakePhrase;

  return (
    <div className="dashboard-page">
      <section className="welcome-section">
        <div className="welcome-copy">
          <h1>
            {greeting()}, <span className="welcome-name">{user.displayName.split(" ")[0]}.</span>
          </h1>
          <p>Ready to turn your ideas into action?</p>
        </div>
        <Link className="primary-button welcome-action" to="/voice">
          <Sparkles size={16} /> Ask JARVIS <ArrowRight size={15} />
        </Link>
      </section>
      <section className="stat-grid" aria-label="Task overview">
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-icon stat-icon-blue">
              <CheckSquare size={17} />
            </span>
            <span className="stat-label">OPEN TASKS</span>
          </div>
          <strong className="stat-value">
            {summaryQuery.isLoading || summaryQuery.isError ? "—" : summary?.openTasks}
          </strong>
          <span className="stat-caption">Across your workspace</span>
        </article>
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-icon stat-icon-red">
              <TriangleAlert size={20} />
            </span>
            <span className="stat-label">OVERDUE</span>
          </div>
          <strong className="stat-value">
            {summaryQuery.isLoading || summaryQuery.isError ? "—" : summary?.overdueTasks}
          </strong>
          <span className="stat-caption">Tasks past their due date</span>
        </article>
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-icon stat-icon-amber">
              <Star size={20} fill="currentColor" />
            </span>
            <span className="stat-label">HIGH PRIORITY</span>
          </div>
          <strong className="stat-value">
            {summaryQuery.isLoading || summaryQuery.isError ? "—" : summary?.highPriorityTasks}
          </strong>
          <span className="stat-caption">Needs your attention</span>
        </article>
        <article className="stat-card">
          <div className="stat-top">
            <span className="stat-icon stat-icon-green">
              <Check size={17} />
            </span>
            <span className="stat-label">COMPLETED</span>
          </div>
          <strong className="stat-value">
            {summaryQuery.isLoading || summaryQuery.isError ? "—" : summary?.completedTasks}
          </strong>
          <span className="stat-caption">Tasks finished</span>
        </article>
      </section>
      <section className="dashboard-columns">
        <article className="panel task-preview">
          <div className="panel-heading">
            <div className="dashboard-panel-title">
              <List size={23} strokeWidth={2.5} />
              <h2>Open Tasks</h2>
            </div>
            <Link to="/tasks" className="text-link">
              View all <ArrowRight size={14} />
            </Link>
          </div>
          {summaryQuery.isError ? (
            <div className="inline-error">
              Tasks could not be loaded. Check your connection and try again.
            </div>
          ) : summaryQuery.isLoading ? (
            <div className="skeleton-lines">
              <i />
              <i />
              <i />
            </div>
          ) : summary?.recentTasks.length ? (
            <ul className="task-preview-list">
              {summary.recentTasks.map((task) => (
                <li key={task.id}>
                  <button
                    className="task-preview-check"
                    type="button"
                    aria-label={`Complete ${task.title}`}
                    title="Complete task"
                    disabled={completeTask.isPending}
                    onClick={() => completeTask.mutate(task.id)}
                  >
                    <Circle size={17} />
                  </button>
                  <div className="task-preview-copy">
                    <strong>{task.title}</strong>
                  </div>
                  <span className="task-preview-due">
                    <CalendarDays size={15} />
                    {task.dueAt ? new Date(task.dueAt).toLocaleDateString() : "No due date"}
                  </span>
                  <span className={`priority-tag priority-tag-${task.priority}`}>
                    {task.priority}
                  </span>
                  <details className="task-preview-menu">
                    <summary aria-label={`More actions for ${task.title}`}>
                      <MoreVertical size={17} />
                    </summary>
                    <div>
                      <Link to="/tasks">Manage in Tasks</Link>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              <div className="empty-icon">
                <CheckSquare size={20} />
              </div>
              <strong>A little room to breathe.</strong>
              <span>Your open tasks will show here when you add them.</span>
              <Link to="/tasks" className="text-link">
                Create a task <ArrowRight size={14} />
              </Link>
            </div>
          )}
          {completeTask.isError && (
            <div className="inline-error" role="alert">
              Could not complete that task. Try again from the Tasks page.
            </div>
          )}
        </article>
        <article className="panel quick-panel">
          <div className="panel-heading">
            <div className="dashboard-panel-title">
              <Zap size={23} fill="currentColor" />
              <h2>Quick Access</h2>
            </div>
          </div>
          <div className="quick-voice-action">
            <Link to="/agent" className="quick-mic-link" aria-label="Open JARVIS microphone">
              <span className="quick-mic-rings" aria-hidden="true" />
              <span className="quick-mic-orb">
                <Mic size={23} />
              </span>
            </Link>
            <strong>Talk to JARVIS</strong>
            <span className="quick-voice-instruction">Say “{wakePhrase}” or click the mic</span>
          </div>
          <Link to="/tasks" className="quick-create-task">
            <Plus size={18} /> Create a task
          </Link>
        </article>
      </section>
    </div>
  );
}
