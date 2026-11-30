// Help: Contact us, and Profile > About > Data sources.
const row = (key, screen, text, max) => ({ key, screen, file: 'src/components', old: '', text, max });
module.exports = [
  row('contact.label', 'Help', 'Contact us', 24),
  row('contact.subject', 'Help: Contact us', 'Doon support', 40),
  row('contact.intro', 'Help: Contact us', 'Write your message above this line. These two lines help us find your report.', 120),
  row('about.section', 'Profile', 'About', 16),
  row('about.row', 'Profile', 'Data sources', 24),
  row('about.title', 'Data sources', 'Data sources', 24),
  row('about.error', 'Data sources', 'This page could not be loaded.', 60),
  row('about.empty', 'Data sources', 'There are no data sources to show yet.', 60),
];
