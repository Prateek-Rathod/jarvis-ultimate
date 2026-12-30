import { useState, type FormEvent, type ReactNode } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  Check,
  Circle,
  Clock3,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api";
import type { Task } from "../../types";

interface TaskPage {
  tasks: Task[];
  pagination: { nextCursor: string | null };
}

interface TaskSummary {
  openTasks: number;
  overdueTasks: number;
  completedTasks: number;
}

type TaskFilter = "all" | "open" | "completed" | "overdue";
type PriorityFilter = "all" | Task["priority"];
type TaskUpdate = Partial<Pick<Task, "title" | "description" | "priority" | "dueAt" | "status">>;
const taskPageLoadedAt = Date.now();

export function TasksPage() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<"low" | "medium" | "high">("medium");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("all");
  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: () => apiRequest<TaskSummary>("/api/v1/dashboard/summary"),
  });
  const tasksQuery = useInfiniteQuery({
    queryKey: ["tasks"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "50" });
      if (pageParam) params.set("cursor", pageParam);
      return apiRequest<TaskPage>(`/api/v1/tasks?${params.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.pagination.nextCursor ?? undefined,
  });
  const createTask = useMutation({
    mutationFn: () =>
      apiRequest<Task>("/api/v1/tasks", {
        method: "POST",
        body: JSON.stringify({
          title,
          priority,
          ...(dueDate ? { dueAt: new Date(`${dueDate}T23:59:00`).toISOString() } : {}),
        }),
      }),
    onSuccess: async () => {
      setTitle("");
      setDueDate("");
      setPriority("medium");
      setError("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
      ]);
    },
    onError: (cause) =>
      setError(cause instanceof ApiError ? cause.message : "Task could not be created."),
  });
  const updateTask = useMutation({
    mutationFn: ({ id, update }: { id: string; update: TaskUpdate }) =>
      apiRequest<Task>(`/api/v1/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify(update),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
      ]);
    },
    onError: (cause) =>
      setError(cause instanceof Error ? cause.message : "Task could not be updated."),
  });
  const deleteTask = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/v1/tasks/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
      ]);
    },
    onError: (cause) =>
      setError(cause instanceof Error ? cause.message : "Task could not be deleted."),
  });
  const tasks = tasksQuery.data?.pages.flatMap((page) => page.tasks) ?? [];
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const matchingTasks = tasks.filter((task) => {
    const matchesSearch =
      !normalizedSearch ||
      `${task.title} ${task.description ?? ""}`.toLocaleLowerCase().includes(normalizedSearch);
    const overdue =
      task.status === "open" &&
      task.dueAt !== null &&
      new Date(task.dueAt).getTime() < taskPageLoadedAt;
    const matchesFilter =
      filter === "all" ||
      (filter === "open" && task.status === "open") ||
      (filter === "completed" && task.status === "completed") ||
      (filter === "overdue" && overdue);
    const matchesPriority = priorityFilter === "all" || task.priority === priorityFilter;
    return matchesSearch && matchesFilter && matchesPriority;
  });
  const openTasks = matchingTasks.filter((task) => task.status === "open");
  const completedTasks = matchingTasks.filter((task) => task.status === "completed");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim()) createTask.mutate();
  }

  return (
    <div className="feature-page">
      <section className="page-intro">
        <div>
          <span className="eyebrow">PERSONAL PRODUCTIVITY</span>
          <h1>Your tasks</h1>
          <p>Keep the important things moving, one step at a time.</p>
        </div>
        <span className="task-count">
          {summaryQuery.isLoading || summaryQuery.isError || !summaryQuery.data
            ? "— open"
            : `${summaryQuery.data.openTasks} open`}
        </span>
      </section>
      <section className="task-stat-grid" aria-label="Task statistics">
        <TaskStatistic
          label="Total tasks"
          value={
            summaryQuery.data ? summaryQuery.data.openTasks + summaryQuery.data.completedTasks : "—"
          }
          icon={<Check size={17} />}
          detail="In your workspace"
        />
        <TaskStatistic
          label="Pending"
          value={summaryQuery.data?.openTasks ?? "—"}
          icon={<Circle size={17} />}
          detail="Open tasks"
        />
        <TaskStatistic
          label="In progress"
          value="—"
          icon={<Sparkles size={17} />}
          detail="Not tracked by task status"
        />
        <TaskStatistic
          label="Completed"
          value={summaryQuery.data?.completedTasks ?? "—"}
          icon={<Check size={17} />}
          detail="Finished tasks"
        />
        <TaskStatistic
          label="Overdue"
          value={summaryQuery.data?.overdueTasks ?? "—"}
          icon={<Clock3 size={17} />}
          detail="Past their due date"
        />
      </section>
      <form className="create-task-form" onSubmit={submit}>
        <div className="create-task-title">
          <Plus size={17} />
          <input
            aria-label="Task title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What needs to get done?"
            maxLength={200}
            required
          />
        </div>
        <div className="create-task-controls">
          <label className="select-wrap">
            <span className="sr-only">Priority</span>
            <select
              value={priority}
              onChange={(event) => setPriority(event.target.value as typeof priority)}
            >
              <option value="low">Low priority</option>
              <option value="medium">Medium priority</option>
              <option value="high">High priority</option>
            </select>
          </label>
          <label className="date-wrap">
            <CalendarDays size={14} />
            <span className="sr-only">Due date</span>
            <input
              type="date"
              aria-label="Due date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </label>
          <button
            className="primary-button task-add-button"
            type="submit"
            disabled={createTask.isPending}
          >
            <Plus size={15} /> Add task
          </button>
        </div>
      </form>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <div className="task-list-toolbar">
        <label className="task-search">
          <Search size={16} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search loaded tasks"
            aria-label="Search loaded tasks"
          />
        </label>
        <label className="task-filter">
          <span className="sr-only">Filter tasks</span>
          <select
            value={filter}
            onChange={(event) => {
              const nextFilter = event.target.value;
              if (
                nextFilter === "all" ||
                nextFilter === "open" ||
                nextFilter === "completed" ||
                nextFilter === "overdue"
              ) {
                setFilter(nextFilter);
              }
            }}
          >
            <option value="all">All statuses</option>
            <option value="open">Pending</option>
            <option value="completed">Completed</option>
            <option value="overdue">Overdue</option>
          </select>
        </label>
        <label className="task-filter">
          <span className="sr-only">Filter by priority</span>
          <select
            value={priorityFilter}
            onChange={(event) => {
              const nextPriority = event.target.value;
              if (
                nextPriority === "all" ||
                nextPriority === "low" ||
                nextPriority === "medium" ||
                nextPriority === "high"
              ) {
                setPriorityFilter(nextPriority);
              }
            }}
          >
            <option value="all">All priorities</option>
            <option value="high">High priority</option>
            <option value="medium">Medium priority</option>
            <option value="low">Low priority</option>
          </select>
        </label>
      </div>
      <section className="panel task-list-panel">
        <div className="panel-heading">
          <div>
            <span className="panel-kicker">IN PROGRESS</span>
            <h2>
              Open tasks <span className="heading-count">{openTasks.length}</span>
            </h2>
          </div>
        </div>
        {tasksQuery.isLoading ? (
          <div className="skeleton-lines">
            <i />
            <i />
            <i />
          </div>
        ) : tasksQuery.isError ? (
          <div className="empty-state">
            <strong>Tasks aren’t available right now.</strong>
            <span>Check that the API and database are configured, then try again.</span>
            <button className="subtle-button" onClick={() => void tasksQuery.refetch()}>
              Retry
            </button>
          </div>
        ) : openTasks.length ? (
          <ul className="full-task-list">
            {openTasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onComplete={() =>
                  updateTask.mutate({ id: task.id, update: { status: "completed" } })
                }
                onUpdate={(update) =>
                  updateTask.mutateAsync({ id: task.id, update }).then(() => undefined)
                }
                onDelete={() => deleteTask.mutate(task.id)}
                disabled={updateTask.isPending || deleteTask.isPending}
              />
            ))}
          </ul>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">
              <Check size={19} />
            </div>
            <strong>
              {normalizedSearch || filter !== "all" || priorityFilter !== "all"
                ? "No matching tasks."
                : "Nothing on your list."}
            </strong>
            <span>
              {normalizedSearch || filter !== "all" || priorityFilter !== "all"
                ? "Adjust your search or filter to see more tasks."
                : "Add a task above to make a little progress."}
            </span>
          </div>
        )}
      </section>
      {filter !== "open" && completedTasks.length > 0 && (
        <section className="panel task-list-panel completed-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">DONE</span>
              <h2>
                Completed <span className="heading-count">{completedTasks.length}</span>
              </h2>
            </div>
          </div>
          <ul className="full-task-list">
            {completedTasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onComplete={() => updateTask.mutate({ id: task.id, update: { status: "open" } })}
                onUpdate={(update) =>
                  updateTask.mutateAsync({ id: task.id, update }).then(() => undefined)
                }
                onDelete={() => deleteTask.mutate(task.id)}
                disabled={updateTask.isPending || deleteTask.isPending}
              />
            ))}
          </ul>
        </section>
      )}
      {tasksQuery.hasNextPage && (
        <>
          <div className="task-pagination">
            <button
              className="secondary-button"
              type="button"
              onClick={() => void tasksQuery.fetchNextPage()}
              disabled={tasksQuery.isFetchingNextPage}
            >
              {tasksQuery.isFetchingNextPage ? (
                <>
                  <LoaderCircle size={15} /> Loading more tasks…
                </>
              ) : (
                "Load more tasks"
              )}
            </button>
          </div>
          <p className="task-search-note">Search and filters apply to the tasks loaded so far.</p>
        </>
      )}
      {tasksQuery.isFetchNextPageError && (
        <div className="inline-error" role="alert">
          Could not load more tasks.{" "}
          <button type="button" onClick={() => void tasksQuery.fetchNextPage()}>
            Retry
          </button>
        </div>
      )}
    </div>
  );
}

function TaskStatistic({
  label,
  value,
  icon,
  detail,
}: {
  label: string;
  value: number | string;
  icon: ReactNode;
  detail: string;
}) {
  return (
    <article className="task-stat-card">
      <span className="task-stat-icon">{icon}</span>
      <span className="task-stat-label">{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function TaskRow({
  task,
  onComplete,
  onUpdate,
  onDelete,
  disabled,
}: {
  task: Task;
  onComplete: () => void;
  onUpdate: (update: TaskUpdate) => Promise<void>;
  onDelete: () => void;
  disabled: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editError, setEditError] = useState("");
  const [editTitle, setEditTitle] = useState(task.title);
  const [editDescription, setEditDescription] = useState(task.description ?? "");
  const [editPriority, setEditPriority] = useState(task.priority);
  const [editDueDate, setEditDueDate] = useState("");

  function startEditing() {
    setEditTitle(task.title);
    setEditDescription(task.description ?? "");
    setEditPriority(task.priority);
    setEditDueDate(task.dueAt ? new Date(task.dueAt).toISOString().slice(0, 10) : "");
    setEditError("");
    setEditing(true);
    setConfirmDelete(false);
  }

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editTitle.trim()) {
      setEditError("Task title is required.");
      return;
    }
    setEditError("");
    try {
      await onUpdate({
        title: editTitle.trim(),
        description: editDescription.trim(),
        priority: editPriority,
        dueAt: editDueDate ? new Date(`${editDueDate}T23:59:00`).toISOString() : null,
      });
      setEditing(false);
    } catch (cause) {
      setEditError(cause instanceof Error ? cause.message : "Task could not be updated.");
    }
  }

  return (
    <li
      className={`full-task-row ${task.status === "completed" ? "task-completed" : ""} ${editing ? "task-row-editing" : ""}`}
    >
      <button
        className="task-check"
        type="button"
        disabled={disabled || editing}
        onClick={onComplete}
        aria-label={task.status === "completed" ? `Reopen ${task.title}` : `Complete ${task.title}`}
      >
        {task.status === "completed" ? <Check size={14} /> : <Circle size={17} />}
      </button>
      {editing ? (
        <form className="task-edit-form" onSubmit={(event) => void saveTask(event)}>
          <label>
            <span>Task title</span>
            <input
              value={editTitle}
              onChange={(event) => setEditTitle(event.target.value)}
              maxLength={200}
              required
            />
          </label>
          <label>
            <span>Description</span>
            <textarea
              value={editDescription}
              onChange={(event) => setEditDescription(event.target.value)}
              maxLength={5000}
              rows={2}
            />
          </label>
          <div className="task-edit-fields">
            <label>
              <span>Priority</span>
              <select
                value={editPriority}
                onChange={(event) => {
                  if (
                    event.target.value === "low" ||
                    event.target.value === "medium" ||
                    event.target.value === "high"
                  ) {
                    setEditPriority(event.target.value);
                  }
                }}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </label>
            <label>
              <span>Due date</span>
              <input
                type="date"
                value={editDueDate}
                onChange={(event) => setEditDueDate(event.target.value)}
              />
            </label>
          </div>
          {editError && (
            <span className="task-edit-error" role="alert">
              {editError}
            </span>
          )}
          <div className="task-edit-actions">
            <button type="submit" className="primary-button" disabled={disabled}>
              <Save size={14} /> Save changes
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setEditing(false)}
              disabled={disabled}
            >
              <X size={14} /> Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="full-task-copy">
            <strong>{task.title}</strong>
            {task.description && <span>{task.description}</span>}
            <div className="task-meta">
              <span className={`priority-tag priority-tag-${task.priority}`}>
                {task.priority} priority
              </span>
              {task.dueAt && (
                <span>
                  <CalendarDays size={12} /> Due {new Date(task.dueAt).toLocaleDateString()}
                </span>
              )}
            </div>
            <details className="task-details">
              <summary>Details</summary>
              <span>Created {new Date(task.createdAt).toLocaleDateString()}</span>
              {task.completedAt && (
                <span>Completed {new Date(task.completedAt).toLocaleDateString()}</span>
              )}
            </details>
          </div>
          {confirmDelete ? (
            <div className="task-delete-confirm" role="group" aria-label="Confirm task deletion">
              <span>Delete this task?</span>
              <button type="button" onClick={onDelete} disabled={disabled}>
                Delete
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} disabled={disabled}>
                Cancel
              </button>
            </div>
          ) : (
            <details className="task-action-menu">
              <summary aria-label={`More actions for ${task.title}`}>
                <MoreHorizontal size={17} />
              </summary>
              <div>
                <button type="button" onClick={startEditing}>
                  <Pencil size={14} /> Edit task
                </button>
                <button type="button" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={14} /> Delete task
                </button>
              </div>
            </details>
          )}
        </>
      )}
    </li>
  );
}
