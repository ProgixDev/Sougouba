import type { LucideIcon } from 'lucide-react-native';
import { create } from 'zustand';

/**
 * The app's dialogs, in its own colors instead of the system's.
 *
 * `Alert.alert` drew a grey iOS box or a Material one, in the system font, with
 * none of the app around it. These are asked for the same way — from a
 * screen, a hook, an effect, anywhere — and drawn once, by `DialogHost` at the
 * root of the app, one at a time: a second dialog asked for while one is open
 * waits its turn, as the system's did.
 *
 * Three shapes:
 * - `notice`: something to read, one button.
 * - `confirm`: a question before an action. Its action may return a promise;
 *   the dialog then stays open, its button spinning, until it settles — the
 *   person sees the cancellation go through rather than a dialog that vanished
 *   on a request still in flight.
 * - `choose`: a short list of ways to do one thing, as a sheet from the bottom
 *   ("take a photo", "choose from the library"). The chosen one runs once the
 *   sheet is gone: it usually opens something of the system's — the camera, the
 *   files — which must not appear under a sheet still leaving.
 */

/** `neutral` in the app's green, `warning` in its terracotta, `danger` for what cannot be undone. */
export type DialogTone = 'neutral' | 'warning' | 'danger';

export interface NoticeRequest {
  title: string;
  message?: string;
  tone?: DialogTone;
  icon?: LucideIcon;
  /** Defaults to `common.ok`. */
  actionLabel?: string;
  onClose?: () => void;
}

export interface ConfirmRequest {
  title: string;
  message?: string;
  /** Defaults to `danger` when `destructive`, `neutral` otherwise. */
  tone?: DialogTone;
  icon?: LucideIcon;
  confirmLabel: string;
  /** Defaults to `common.cancel`. */
  cancelLabel?: string;
  destructive?: boolean;
  /** A returned promise keeps the dialog open, spinning, until it settles. */
  onConfirm: () => unknown;
  onCancel?: () => void;
}

export interface ChoiceOption {
  label: string;
  icon?: LucideIcon;
  onPress: () => unknown;
}

export interface ChoiceRequest {
  title: string;
  message?: string;
  options: ChoiceOption[];
  /** Defaults to `common.cancel`. */
  cancelLabel?: string;
}

export type DialogRequest =
  | ({ kind: 'notice' } & NoticeRequest)
  | ({ kind: 'confirm' } & ConfirmRequest)
  | ({ kind: 'choice' } & ChoiceRequest);

export interface DialogEntry {
  id: number;
  request: DialogRequest;
  /** Its action is running: buttons hold, the scrim does not dismiss. */
  busy: boolean;
  /** Playing its way out; gone after `DIALOG_EXIT_MS`. */
  leaving: boolean;
}

/** Long enough for the exit to be seen, short enough that nothing waits on it. */
export const DIALOG_EXIT_MS = 170;

interface DialogState {
  queue: DialogEntry[];
  open: (request: DialogRequest) => void;
  setBusy: (id: number, busy: boolean) => void;
  /** Plays the dialog out, then forgets it and runs `then`. */
  close: (id: number, then?: () => unknown) => void;
}

let nextId = 1;

export const useDialogStore = create<DialogState>((set, get) => ({
  queue: [],
  open: (request) => set((s) => ({ queue: [...s.queue, { id: nextId++, request, busy: false, leaving: false }] })),
  setBusy: (id, busy) => set((s) => ({ queue: s.queue.map((e) => (e.id === id ? { ...e, busy } : e)) })),
  close: (id, then) => {
    const entry = get().queue.find((e) => e.id === id);
    if (!entry || entry.leaving) return;
    set((s) => ({ queue: s.queue.map((e) => (e.id === id ? { ...e, leaving: true } : e)) }));
    setTimeout(() => {
      set((s) => ({ queue: s.queue.filter((e) => e.id !== id) }));
      then?.();
    }, DIALOG_EXIT_MS);
  },
}));

export const dialog = {
  notice: (request: NoticeRequest) => useDialogStore.getState().open({ kind: 'notice', ...request }),
  confirm: (request: ConfirmRequest) => useDialogStore.getState().open({ kind: 'confirm', ...request }),
  choose: (request: ChoiceRequest) => useDialogStore.getState().open({ kind: 'choice', ...request }),
};
