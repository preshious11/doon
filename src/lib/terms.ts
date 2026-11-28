// A person must have accepted the version of the Terms and Privacy policy that is current in the backend (app_flags.terms_version).
// If the current version is not known yet, nobody is blocked; the check runs again on the next launch.
export function needsTermsAcceptance(accepted: string | null | undefined, current: string | null | undefined): boolean {
  if (!current) return false;
  return accepted !== current;
}

// An account made a moment ago, in the sign-up that is happening now, is a new sign-up (Google or Apple). Anything older is a
// person who already had an account.
export const NEW_ACCOUNT_WINDOW_MS = 60_000;

export function isNewAccount(createdAt: string | null | undefined, now: number = Date.now(), windowMs: number = NEW_ACCOUNT_WINDOW_MS): boolean {
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  return Number.isFinite(created) && now - created >= 0 && now - created < windowMs;
}

export type TermsGateMode = 'none' | 'new' | 'returning';

// none: nothing to ask. new: a sign-up through a provider, shown the sign-up agreement; declining removes that half-made account.
// returning: an existing person who never accepted this version, shown once; declining only signs them out.
export function termsGateMode(accepted: string | null | undefined, current: string | null | undefined, createdAt: string | null | undefined, now: number = Date.now()): TermsGateMode {
  if (!needsTermsAcceptance(accepted, current)) return 'none';
  return isNewAccount(createdAt, now) ? 'new' : 'returning';
}

// Accept is enabled once the person has read to the very end. Text that fits on the screen has nothing to scroll, so it is enabled at once.
export function reachedEnd(offsetY: number, viewHeight: number, contentHeight: number, tolerance = 24): boolean {
  return viewHeight > 0 && contentHeight > 0 && offsetY + viewHeight >= contentHeight - tolerance;
}

export function contentFits(contentHeight: number, viewHeight: number): boolean {
  return viewHeight > 0 && contentHeight > 0 && contentHeight <= viewHeight + 1;
}

export function acceptEnabled(state: { viewHeight: number; contentHeight: number; offsetY: number }): boolean {
  return contentFits(state.contentHeight, state.viewHeight) || reachedEnd(state.offsetY, state.viewHeight, state.contentHeight);
}

// What declining does. Only an account made a moment ago in this very sign-up is removed. Declining never deletes an account that
// existed before: that person is signed out and the account is kept.
export function declineAction(mode: TermsGateMode): 'delete_account' | 'sign_out' {
  return mode === 'new' ? 'delete_account' : 'sign_out';
}
