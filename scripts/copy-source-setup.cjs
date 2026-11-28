// Copy for email confirmation and the setup steps. Wording for the first three is exact. Every step has a title that says what the step
// is, one line that says what to do, and a button that says the action. Later rows override earlier rows with the same key.
module.exports = [
  { key: 'verified.title', screen: 'Email confirmed', file: 'src/app/account-verified.tsx', old: 'Email confirmed', text: 'Email confirmed', max: 40 },
  { key: 'verified.subtitle', screen: 'Email confirmed', file: 'src/app/account-verified.tsx', old: 'Your account is ready.', text: 'Next, set up your account so we can show you the signals you care about.', max: 100 },
  { key: 'verified.button', screen: 'Email confirmed', file: 'src/app/account-verified.tsx', old: 'Continue', text: 'Set up account', max: 30 },
  { key: 'setup.markets.title', screen: 'Setup: markets', file: 'src/app/setup/markets.tsx', old: 'Which markets do you trade?', text: 'What do you trade?', max: 40 },
  { key: 'setup.markets.line', screen: 'Setup: markets', file: 'src/app/setup/markets.tsx', old: 'Pick all that apply', text: 'Pick the markets you want signals for. You can change this later.', max: 90 },
  { key: 'setup.markets.button', screen: 'Setup: markets', file: 'src/app/setup/markets.tsx', old: 'Next', text: 'Continue', max: 20 },
  { key: 'setup.experience.title', screen: 'Setup: experience', file: 'src/app/setup/experience.tsx', old: 'What’s your trading experience?', text: 'How long have you been trading?', max: 40 },
  { key: 'setup.experience.line', screen: 'Setup: experience', file: 'src/app/setup/experience.tsx', old: 'Pick one', text: 'This helps us explain things at the right level.', max: 90 },
  { key: 'setup.experience.button', screen: 'Setup: experience', file: 'src/app/setup/experience.tsx', old: 'Next', text: 'Continue', max: 20 },
  { key: 'setup.platforms.title', screen: 'Setup: platforms', file: 'src/app/setup/platforms.tsx', old: 'Where do you place your trades?', text: 'Where do you trade?', max: 40 },
  { key: 'setup.platforms.line', screen: 'Setup: platforms', file: 'src/app/setup/platforms.tsx', old: 'Please select all that apply', text: 'Pick the platforms you use. Signals link out to them.', max: 90 },
  { key: 'setup.platforms.button', screen: 'Setup: platforms', file: 'src/app/setup/platforms.tsx', old: 'Next', text: 'Continue', max: 20 },
  { key: 'setup.watchlist.title', screen: 'Setup: watchlist', file: 'src/app/setup/watchlist.tsx', old: 'Pick assets to follow', text: 'What do you want to follow?', max: 40 },
  { key: 'setup.watchlist.line', screen: 'Setup: watchlist', file: 'src/app/setup/watchlist.tsx', old: 'Please select all that apply', text: 'Pick assets to keep an eye on. You can change this later.', max: 90 },
  { key: 'setup.watchlist.button', screen: 'Setup: watchlist', file: 'src/app/setup/watchlist.tsx', old: 'Complete', text: 'Finish setup', max: 20 },
];
