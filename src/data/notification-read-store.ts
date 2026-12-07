import { isCurrent, personalKey, type AccountScope } from '@/state/account-scope';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

const legacyKey = 'doon:notifications-read';

type ReadState = {
  readIds: string[];
  readBefore: number;
};

let state: ReadState = { readIds: [], readBefore: 0 };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

let hydrated = Promise.resolve();

export function activateNotificationReadState(account: AccountScope) {
  state = { readIds: [], readBefore: 0 };
  emit();
  void AsyncStorage.removeItem(legacyKey).catch(() => undefined);
  if (!account.userId) return;
  const key = 'doon:' + personalKey(account, 'notifications-read');
  hydrated = AsyncStorage.getItem(key).then((raw) => {
    if (!raw || !isCurrent(account)) return;
    const saved = JSON.parse(raw) as Partial<ReadState>;
    state = {
      readIds: [...new Set([...state.readIds, ...(Array.isArray(saved.readIds) ? saved.readIds : [])])],
      readBefore: Math.max(state.readBefore, typeof saved.readBefore === 'number' ? saved.readBefore : 0),
    };
    emit();
  }).catch(() => undefined);
}

function persist(account: AccountScope) {
  void hydrated.then(() => {
    if (isCurrent(account)) return AsyncStorage.setItem('doon:' + personalKey(account, 'notifications-read'), JSON.stringify(state));
  }).catch(() => undefined);
}

export function isNotificationUnread(id: string, at: number): boolean {
  return at > state.readBefore && !state.readIds.includes(id);
}

export function markNotificationRead(account: AccountScope, id: string): void {
  if (!account.userId || !isCurrent(account) || state.readIds.includes(id)) return;
  state = { ...state, readIds: [...state.readIds, id] };
  persist(account);
  emit();
}

export function markAllNotificationsRead(account: AccountScope, latestAt = Date.now()): void {
  if (!account.userId || !isCurrent(account)) return;
  state = {
    readIds: [],
    readBefore: Math.max(state.readBefore, latestAt, Date.now()),
  };
  persist(account);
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
