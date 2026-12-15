const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const jsx = require('react/jsx-runtime');

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { resolve, promise };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const boundary = () => load('src/state/account-scope.ts');
function disk() {
  const values = new Map();
  return { values, getItem: async k => values.get(k), setItem: async (k, v) => values.set(k, v),
    removeItem: async k => values.delete(k) };
}

test('external sign-out invalidates the journal tree; refreshing the same user preserves it', () => {
  const scope = boundary();
  const a = scope.switchAccount('A');
  assert.equal(scope.switchAccount('A'), a);
  assert.equal(a.signal.aborted, false);
  // Inspect the actual navigator elements for the active journal URL on each auth render.
  const Stack = Object.assign(() => null, { Screen: () => null, Protected: () => null });
  const layout = load('src/app/_layout.tsx', {
    react: { useEffect() {} }, 'react/jsx-runtime': jsx, 'react-native': {},
    '@expo-google-fonts/inter': {}, '@expo-google-fonts/special-gothic-expanded-one': {},
    'expo-font': { useFonts: () => [true] }, 'expo-splash-screen': { preventAutoHideAsync() {} },
    'expo-router': { Stack, DarkTheme: { colors: {} } }, 'expo-status-bar': {},
    '@/state/auth-context': { useAuth: () => ({ account: scope.currentAccount() }) },
    '@/state/data-context': {}, '@/state/setup-context': {}, '@/state/terms-context': { TermsProvider: () => null },
    '@/lib/copy': {}, '@/theme': {},
    '@/theme/theme-context': { useColors: () => ({}), useScheme: () => 'dark' },
    '@/components/app-status-gate': {}, '@/components/state-message': {}, '@/components/terms-gate': {}, '@/components/screen': { Screen: () => null },
    '@/utils/navigation-guard': {}, '@/lib/error-report': { installErrorReporting() {} },
  });
  const root = layout.default();
  let screen = root;
  while (screen.props.children) screen = screen.props.children;
  function guardedJournal() {
    const navigator = screen.type().props.children[1];
    const group = navigator.props.children.find(child => child.type === Stack.Protected);
    const routes = group.props.children.flat(Infinity).map(child => child.props.name);
    for (const name of ['journal/index', 'journal/[id]']) assert.ok(routes.includes(name));
    for (const name of ['sign-in', 'reset-password', 'forgot-password', 'verify', 'auth/callback'])
      assert.ok(!routes.includes(name));
    return group.props.guard;
  }
  assert.equal(guardedJournal(), true);
  const guest = scope.switchAccount(null);
  assert.equal(guardedJournal(), false);
  assert.equal(a.signal.aborted, true);
  assert.notEqual(guest.generation, a.generation);
  assert.notEqual(scope.switchAccount('A'), a);

});

test('a failed B profile load starts empty and a late A save cannot publish', async () => {
  const scope = boundary(), pending = deferred(), prefs = {}; let notifiedMarkets;
  let auth, local;
  const react = {
    createContext: () => ({ Provider: 'Setup' }), useCallback: f => f, useMemo: f => f(),
    useRef: current => ({ current }), useEffect: f => { f(); },
    useState: initial => {
      const slot = local.length;
      const instance = local;
      instance.push(initial);
      return [initial, update => { instance[slot] = typeof update === 'function' ? update(instance[slot]) : update; }];
    },
  };
  const { SetupProvider } = load('src/state/setup-context.tsx', {
    react, 'react/jsx-runtime': jsx, './account-scope': scope, '@/data/prefs': { prefs },
    '@/data/live': {touch() { notifiedMarkets = [...prefs.markets]; }},
    '@/state/auth-context': { useAuth: () => auth }, '@/state/data-context': { useData: () => ({ status: 'ready' }) },
    '@/utils/haptics': {}, 'react-native': {Alert:{alert:()=>{}}},
    '@/data/user-sync': { preferenceSession: (account,publish) => ({
      refresh: async () => {
        if (account.userId === 'B') throw Error('offline');
        publish({displayName:'Private A',watchlist:['A-symbol'],markets:['crypto'],platforms:[],onboardingDone:true});
      },
      mutate: async () => { await pending.promise; return {status:'success'}; },
    }) },
  });
  function mount(id) {
    auth = { account: scope.switchAccount(id), session: { user: { email: id + '@example.test' } } };
    local = [];
    const child = SetupProvider({ children: null });
    local = [];
    return { key: child.key, value: child.type(child.props).props.value, state: local };
  }
  const a = mount('A');
  await tick();
  assert.equal(a.state[0].displayName, 'Private A');
  assert.deepEqual(prefs.markets, ['crypto']);
  assert.deepEqual(notifiedMarkets, ['crypto']);
  const save = a.value.setDisplayName('late A');
  const b = mount('B');
  assert.notEqual(a.key, b.key);
  pending.resolve(true);
  assert.equal(await save, false);
  await tick();
  assert.equal(b.state[0].loaded, false);
  assert.equal(b.state[0].loadFailed, true);
  assert.equal(b.state[0].displayName, '');
  assert.equal(b.state[0].email, '');
  assert.equal(b.state[0].watchlist.length, 0);
});

test('a delayed catalogue response cannot replace B statistics or refill the signed-out store', async () => {
  const scope = boundary(), pending = deferred();
  let response = pending.promise;
  const { loadCatalogue, store } = load('src/data/store.ts', {
    '@/state/account-scope': scope, '@/lib/rule-lessons': { ruleLessonRows: () => [] },
    '@/lib/supabase': { supabase: { rpc: async () => ({ data: [] }), from: table => {
      const value = table === 'signal_stats' ? response : Promise.resolve({ data: [] });
      const chain = new Proxy({}, { get: (_, key) => key === 'then' ? value.then.bind(value) : () => chain });
      return chain;
    } } },
  });
  const stats = symbol => ({ period: 'all', asset_class: 'crypto', symbol, closed_count: 1,
    wins: 1, losses: 0, expired_count: 0, win_rate: 100, net_r: 1, avg_r: 1 });
  const old = loadCatalogue(scope.switchAccount('A'));
  response = Promise.resolve({ data: [stats('B'), { ...stats('ignored'), period: null }] });
  await loadCatalogue(scope.switchAccount('B'));
  pending.resolve({ data: [stats('A')] });
  await old;
  assert.deepEqual(Array.from(store.get().stats, row => row.symbol), ['B']);
  const b = scope.currentAccount();
  scope.switchAccount(null);
  store.clear();
  await loadCatalogue(b);
  assert.equal(store.get().stats.length, 0);
});

test('calculator restart loads only the owner key and discards the unowned balance', async () => {
  const storage = disk();
  const device = load('src/lib/device-store.ts', { '@react-native-async-storage/async-storage': storage });
  const first = boundary(), a = first.switchAccount('A');
  await device.writeDevice(first.personalKey(a, 'position-size'), { account: '12000', risk: '3' });
  await device.writeDevice('position-size', { account: '99999', risk: '5' });
  const restarted = boundary(), b = restarted.switchAccount('B');
  const slots = [];
  const sheet = load('src/app/position-size-sheet.tsx', {
    react: { useEffect: f => { f(); }, useState: initial => {
      const slot = slots.push(initial) - 1; return [initial, value => { slots[slot] = value; }];
    } }, 'react/jsx-runtime': jsx, 'react-native': {}, 'expo-router': { useLocalSearchParams: () => ({}) },
    '@/state/account-scope': restarted, '@/state/auth-context': { useAuth: () => ({ account: b }) },
    '@/components/app-text': {}, '@/components/sheet-parts': {}, '@/components/text-field': {},
    '@/data/store': { store: { get: () => ({ signals: [], assets: [] }) } },
    '@/lib/copy': { useCopy: () => k => k }, '@/lib/device-store': device,
    '@/lib/position-size': { DEFAULT_RISK_PERCENT: 1 }, '@/theme': {}, '@/theme/theme-context': { createStyles: () => () => ({}) },
  });
  sheet.default();
  await tick();
  assert.deepEqual(slots, ['', '1', true]);
  assert.equal(storage.values.has('doon:position-size'), false);
  assert.equal((await device.readDevice(first.personalKey(a, 'position-size'), {})).account, '12000');
});

test('late notification hydration and taps from A cannot change B read state', async () => {
  const scope = boundary(), storage = disk(), pending = deferred();
  const a = scope.switchAccount('A');
  const read = load('src/data/notification-read-store.ts', {
    react: {}, '@/state/account-scope': scope,
    '@react-native-async-storage/async-storage': { ...storage,
      getItem: key => key.includes(':A:') ? pending.promise : storage.getItem(key) },
  });
  read.activateNotificationReadState(a);
  const b = scope.switchAccount('B');
  read.activateNotificationReadState(b);
  read.markNotificationRead(b, 'B-read');
  read.markAllNotificationsRead(a);
  pending.resolve(JSON.stringify({ readIds: ['A-read'], readBefore: 5000 }));
  await tick();
  assert.equal(read.isNotificationUnread('A-read', 1), true);
  assert.equal(read.isNotificationUnread('B-read', 1), false);
  assert.deepEqual(JSON.parse(storage.values.get('doon:account:B:notifications-read')).readIds, ['B-read']);
});

test('a notification response from an obsolete terms version cannot open content', () => {
  const scope = boundary(), account = scope.switchAccount('A');
  let allowed = true, tap;
  const routes = [];
  const api = load('src/lib/notifications.ts', {
    '@/state/account-scope': scope, 'expo-constants': {},
    'expo-router': { router: { push: route => routes.push(route), navigate: route => routes.push(route) } },
    'react-native': { Platform: { OS: 'ios' } }, '@react-native-async-storage/async-storage': {},
    '@/lib/notification-permission': {}, '@/lib/push-binding': {},
    'expo-notifications': { setNotificationHandler() {}, addNotificationResponseReceivedListener: callback => {
      tap = callback; return { remove() {} };
    } },
  });
  api.listenNotificationTaps(account, () => allowed);
  const response = { notification: { request: { content: { data: { pathname: '/signal/[id]', params: { id: 'synthetic' } } } } } };
  tap(response);
  assert.equal(routes.length, 1);
  response.notification.request.content.data.params.id = { unsafe: true };
  tap(response);
  assert.equal(routes[1], '/notifications');
  allowed = false;
  tap(response);
  assert.equal(routes.length, 2);
});

test('auth events win over stale bootstrap; failed logout keeps the session and exposes failure', async () => {
  const scope = boundary(), initial = deferred();
  let listener, latest, reads = 0, authError = { message: 'network' };
  const a = scope.switchAccount('A');
  const session = { user: { id: 'A' } };
  let sdkSession = session, finishLogout = false;
  const reset = [];
  const provider = load('src/state/auth-context.tsx', {
    react: { createContext: () => ({ Provider: 'Auth' }), useMemo: f => f(), useCallback: f => f,
      useRef: current => ({ current }), useEffect: f => { f(); },
      useState: value => value && 'session' in Object(value) ? [{ session, account: a }, v => { latest = v; }] : [value, () => {}] },
    'react/jsx-runtime': jsx, 'react-native': { Platform: { OS: 'web' } }, 'expo-linking': {},
    './account-scope': scope, '@/data/prefs': { prefs: {} }, '@/data/live': { stopLive: () => {} },
    '@/data/store': { store: { clear: () => reset.push('clear') } }, '@/data/sort-store': { resetWatchOrder: () => {} },
    '@/data/notification-read-store': { activateNotificationReadState: () => {} },
    '@/lib/push-binding': { leavePushAccount() {} },
    '@/lib/notifications': { signOutAfterPushCleanup: (_scope, signOut) => signOut() },
    '@/lib/supabase': { supabase: { auth: {
      onAuthStateChange: cb => { listener = cb; return { data: { subscription: {} } }; },
      getSession: () => reads++ === 0 ? initial.promise : Promise.resolve({ data: { session: sdkSession } }),
      signOut: async () => {
        if (finishLogout) { sdkSession = null; listener('SIGNED_OUT', null); }
        return { error: authError };
      },
    } } },
  });
  const auth = provider.AuthProvider({ children: null }).props.value;
  await assert.rejects(auth.signOut(), /Sign-out failed/);
  authError = null;
  await assert.rejects(auth.signOut(), /Sign-out unconfirmed/);
  assert.equal(scope.currentAccount(), a);
  listener('TOKEN_REFRESHED', session);
  assert.equal(latest.account, a);
  assert.equal(reset.length, 0);
  finishLogout = true;
  await auth.signOut();
  initial.resolve({ data: { session } });
  await tick();
  assert.equal(latest.session, null);
  assert.equal(reset.length, 1);
});

test('token retrieval started for A cannot register on B; logout waits for a submitted registration', async () => {
  const scope = boundary(), token = deferred(), submitted = deferred(), events = [];
  let lookup = token.promise;
  const notifications = load('src/lib/notifications.ts', {
    '@/state/account-scope': scope, 'expo-constants': { default: {} }, 'expo-router': {},
    'react-native': { Platform: { OS: 'ios' } }, '@react-native-async-storage/async-storage': {},
    '@/lib/notification-permission': {}, 'expo-notifications': {
      setNotificationHandler() {}, getPermissionsAsync: async () => ({ status: 'granted' }),
      getExpoPushTokenAsync: () => lookup,
    }, '@/lib/push-binding': {
      enrollPushEndpoint: async account => { events.push(account.userId); await submitted.promise; return true; },
      relinquishPushBinding: async () => { events.push('delete'); },
    },
  });
  const a = scope.switchAccount('A');
  const stale = notifications.registerPushToken(a);
  await tick();
  const b = scope.switchAccount('B');
  token.resolve({ data: 'synthetic-device' });
  assert.equal((await stale).ok, false);
  assert.deepEqual(events, []);
  lookup = Promise.resolve({ data: 'synthetic-device' });
  const registration = notifications.registerPushToken(b);
  await tick();
  const logout = notifications.signOutAfterPushCleanup(b, async () => { events.push('logout'); });
  assert.equal((await notifications.registerPushToken(b)).ok, false);
  assert.deepEqual(events, ['B']);
  submitted.resolve({});
  await Promise.all([registration, logout]);
  assert.deepEqual(events, ['B', 'delete', 'logout']);
});

function logoutHarness(lookup, remove, register = assert.fail, permission = 'granted') {
  const scope = boundary(), account = scope.switchAccount('A');
  const api = load('src/lib/notifications.ts', {
    '@/state/account-scope': scope, 'expo-constants': {}, 'expo-router': {},
    'react-native': { Platform: { OS: 'ios' } }, '@react-native-async-storage/async-storage': {},
    '@/lib/notification-permission': {}, 'expo-notifications': {
      setNotificationHandler() {}, getPermissionsAsync: async () => ({ status: permission }),
      getExpoPushTokenAsync: lookup,
    }, '@/lib/push-binding': {
      enrollPushEndpoint: register,
      relinquishPushBinding: (_account, signal) => remove(signal),
    },
  });
  return { scope, account, register: () => api.registerPushToken(account),
    logout: (finish, ms) => api.signOutAfterPushCleanup(account, finish, ms) };
}

test('logout releases its acknowledged binding without looking up an Expo token', async () => {
  let calls = 0;
  const h = logoutHarness(assert.fail, async () => {}, assert.fail, 'denied');
  assert.equal((await h.register()).ok, false);
  await h.logout(async () => { calls++; });
  assert.equal(calls, 1);
});

test('binding revocation may fail without suppressing auth sign-out', async () => {
  const events = [];
  const h = logoutHarness(async () => ({ data: 'device' }), async () => {
    events.push('delete A'); throw Error('unavailable');
  });
  await h.logout(async () => { events.push('auth'); });
  assert.deepEqual(events, ['delete A', 'auth']);
});

test('cleanup deadline permits logout and disables late retries', async () => {
  const pending = deferred();
  let signal, attempts = 0, calls = 0;
  const h = logoutHarness(async () => ({ data: 'device' }), s => {
    attempts++; signal = s; return pending.promise;
  });
  await h.logout(async () => { calls++; }, 15);
  assert.equal(calls, 1);
  assert.equal(signal.aborted, true);
  h.scope.switchAccount('B');
  pending.resolve({ error: true });
  await tick();
  assert.equal(attempts, 1);
});

test('a pending registration shares the cleanup deadline and cannot start a late deletion', async () => {
  const pending = deferred(), submitted = deferred();
  let deletes = 0;
  const h = logoutHarness(async () => ({ data: 'device' }), async () => { deletes++; return {}; },
    () => { submitted.resolve(); return pending.promise; });
  const registration = h.register();
  await submitted.promise;
  await h.logout(async () => { h.scope.switchAccount(null); }, 15);
  h.scope.switchAccount('B');
  pending.resolve({});
  assert.equal((await registration).ok, false);
  assert.equal(deletes, 0);
});

test('a switch during binding cleanup cancels A logout', async () => {
  const pending = deferred();
  let deletes = 0, calls = 0;
  const h = logoutHarness(assert.fail, async signal => {
    await pending.promise;
    if (!signal.aborted) deletes++;
  });
  const logout = h.logout(async () => { calls++; });
  await tick();
  h.scope.switchAccount('B');
  await assert.rejects(logout, /Account changed/);
  pending.resolve({ data: 'device' });
  await tick();
  assert.equal(deletes, 0);
  assert.equal(calls, 0);
  assert.equal(h.scope.currentAccount().userId, 'B');
});

test('an in-flight session replacement finishes before the queued logout identity check', async () => {
  const b = deferred(), scope = boundary(), a = scope.switchAccount('A');
  const signingIn = scope.authTransition(async () => { await b.promise; scope.switchAccount('B'); });
  const stillA = scope.authTransition(async () => scope.isCurrent(a));
  b.resolve();
  await signingIn;
  assert.equal(await stillA, false);
});
