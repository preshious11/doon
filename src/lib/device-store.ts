import AsyncStorage from '@react-native-async-storage/async-storage';

// Small things the phone remembers for itself (last calculator values, chosen filters). Nothing here is sent to the server.
export async function readDevice<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(`doon:${key}`);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    return { ...fallback, ...parsed } as T;
  } catch {
    return fallback;
  }
}

export async function writeDevice(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(`doon:${key}`, JSON.stringify(value));
  } catch {
    // Not remembering is fine; the next visit starts from the defaults.
  }
}

export async function discardDevice(key: string): Promise<void> {
  await AsyncStorage.removeItem('doon:' + key).catch(() => undefined);
}
