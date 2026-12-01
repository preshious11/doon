// The rules for asking about notifications, kept free of any phone code so they can be tested.
//   * The phone's own permission dialog is shown once per install, when Home first opens. Doon has no sheet of its own for it.
//   * The person is never sent to the phone's Settings unprompted.
//   * Settings is offered in exactly one place: when they tap a switch in Profile > Notifications while the phone has
//     notifications off.

export type OsStatus = 'granted' | 'denied' | 'undetermined';
export type OsPermission = { status: OsStatus; canAskAgain: boolean };

export type OpeningStep = 'register' | 'ask_system_now' | 'nothing';
export type AllowStep = 'register' | 'stay';
export type SwitchStep = 'save' | 'ask_system' | 'show_settings_sheet';

/** What to do when Home opens. */
export function openingStep(os: OsPermission, sheetShownBefore: boolean): OpeningStep {
  if (os.status === 'granted') return 'register';
  if (sheetShownBefore) return 'nothing';
  // The phone has already refused and will not show its dialog again: asking would do nothing, and Settings is never opened unprompted.
  if (os.status === 'denied' && !os.canAskAgain) return 'nothing';
  return 'ask_system_now';
}

/** After Allow is tapped and the system has answered. */
export function afterAllow(os: OsPermission): AllowStep {
  return os.status === 'granted' ? 'register' : 'stay';
}

/** A switch tapped in Profile > Notifications. */
export function switchStep(os: OsPermission): SwitchStep {
  if (os.status === 'granted') return 'save';
  if (os.status === 'undetermined' || os.canAskAgain) return 'ask_system';
  return 'show_settings_sheet';
}
