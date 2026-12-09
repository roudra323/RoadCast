import type { ErrorSeverity } from "@/utils/errorPresentation";

export type ToastSeverity = ErrorSeverity | "success" | "info";

export interface ToastInput {
  readonly title: string;
  readonly message: string;
  readonly hint?: string | null;
  readonly severity: ToastSeverity;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly autoHideMs?: number | null;
}

export interface Toast extends ToastInput {
  readonly id: number;
  /** Bumped when an identical toast is pushed again, so the card restarts its timer. */
  readonly repeat: number;
}

export const MAX_VISIBLE_TOASTS = 3;
export const DEFAULT_AUTO_HIDE_MS = 8000;

type Listener = () => void;

let toasts: readonly Toast[] = [];
let nextId = 1;
const listeners = new Set<Listener>();

/** Replace the toast list and notify every subscriber. */
function emit(next: readonly Toast[]): void {
  toasts = next;
  for (const listener of listeners) listener();
}

/** Show a toast; an identical visible toast is refreshed instead of stacked twice. */
export function pushToast(input: ToastInput): number {
  const duplicate = toasts.find(
    (toast) => toast.title === input.title && toast.message === input.message,
  );
  if (duplicate) {
    emit(
      toasts.map((toast) =>
        toast.id === duplicate.id ? { ...toast, ...input, repeat: toast.repeat + 1 } : toast,
      ),
    );
    return duplicate.id;
  }
  const toast: Toast = { ...input, id: nextId, repeat: 0 };
  nextId += 1;
  emit([...toasts, toast].slice(-MAX_VISIBLE_TOASTS));
  return toast.id;
}

/** Remove one toast; does nothing if it is already gone. */
export function dismissToast(id: number): void {
  if (toasts.some((toast) => toast.id === id)) {
    emit(toasts.filter((toast) => toast.id !== id));
  }
}

/** Remove every toast. */
export function clearToasts(): void {
  emit([]);
}

/** Listen for toast changes (for useSyncExternalStore); returns an unsubscribe function. */
export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Current toast list (for useSyncExternalStore). */
export function getToastSnapshot(): readonly Toast[] {
  return toasts;
}
