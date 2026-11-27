import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'doon:notifications-read';

type ReadState = {
  readIds: string[];
  readBefore: number;
};

let state: ReadState = { readIds: [], readBefore: 0 };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function persist() {
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => undefined);
}

AsyncStorage.getItem(STORAGE_KEY)
  .then((raw) => {
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<ReadState>;
    state = {
      readIds: Array.isArray(parsed.readIds) ? parsed.readIds : [],
      readBefore: typeof parsed.readBefore === 'number' ? parsed.readBefore : 0,
    };
    emit();
  })
  .catch(() => undefined);

export function isNotificationUnread(id: string, at: number): boolean {
  return at > state.readBefore && !state.readIds.includes(id);
}

export function markNotificationRead(id: string): void {
  if (state.readIds.includes(id)) return;
  state = { ...state, readIds: [...state.readIds, id] };
  persist();
  emit();
}

export function markAllNotificationsRead(latestAt = Date.now()): void {
  state = {
    readIds: [],
    readBefore: Math.max(state.readBefore, latestAt, Date.now()),
  };
  persist();
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNotificationReadState(): ReadState {
  return useSyncExternalStore(subscribe, () => state);
}

// Forget which notifications were read, so the next person to sign in on this device starts clean.
export async function clearNotificationReadState(): Promise<void> {
  state = { readIds: [], readBefore: 0 };
  emit();
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
}
