// A person must have accepted the version of the Terms and Privacy policy that is current in the backend (app_flags.terms_version).
// If the current version is not known yet, nobody is blocked; the check runs again on the next launch.
export function needsTermsAcceptance(accepted: string | null | undefined, current: string | null | undefined): boolean {
  if (!current) return false;
  return accepted !== current;
}
