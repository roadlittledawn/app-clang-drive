/** What a toast offers besides closing: a button (Undo) or a link (Open it). */
export type ToastAction = { label: string; run: () => void } | { label: string; href: string };

export interface Toast {
  id: number;
  text: string;
  action?: ToastAction;
  /** Bumped on every update, so the toast's timer starts over. */
  version: number;
}

export type ToastInput = { text: string; action?: ToastAction };

/** How long a toast stays, unless paused (hover, focus, or the tab in the background). */
export const TOAST_MS = 8000;
/** At most this many at once; a new one pushes out the oldest. */
export const MAX_TOASTS = 3;

/** The app's success messages, oldest first. A plain external store, read with useSyncExternalStore. */
export class ToastStore {
  private toasts: readonly Toast[] = [];
  private listeners = new Set<() => void>();
  private nextId = 1;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.toasts;

  show(input: ToastInput): number {
    const id = this.nextId++;
    this.set([...this.toasts, { id, version: 0, ...input }].slice(-MAX_TOASTS));
    return id;
  }

  /** Replaces a toast's text and action (say, "Restored" after Undo) and restarts its timer. */
  update(id: number, input: ToastInput): void {
    if (!this.toasts.some((t) => t.id === id)) return;
    this.set(this.toasts.map((t) => (t.id === id ? { id, version: t.version + 1, ...input } : t)));
  }

  dismiss(id: number): void {
    if (this.toasts.some((t) => t.id === id)) this.set(this.toasts.filter((t) => t.id !== id));
  }

  /** Runs a toast's button action once: the button goes away so it can't be pressed twice. */
  act(id: number): void {
    const toast = this.toasts.find((t) => t.id === id);
    if (!toast?.action || !("run" in toast.action)) return;
    const { run } = toast.action;
    this.set(this.toasts.map((t) => (t.id === id ? { ...t, action: undefined } : t)));
    run();
  }

  private set(next: readonly Toast[]) {
    this.toasts = next;
    for (const l of this.listeners) l();
  }
}
