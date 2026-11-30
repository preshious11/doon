// New wording for the context and honesty work (sentiment, quiet markets, support, data sources). No Figma frame exists for these, so each line is plain and short.
const row = (key, screen, text, max) => ({ key, screen, file: 'src/components', old: '', text, max });
module.exports = [
  row('sentiment.title', 'Explore: Bitcoin sentiment', 'Bitcoin sentiment', 30),
  row('sentiment.value', 'Explore: Bitcoin sentiment', '{value} out of 100', 24),
  row('sentiment.updated', 'Explore: Bitcoin sentiment', 'Updated {when}', 30),
  row('sentiment.credit', 'Explore: Bitcoin sentiment', 'Source: Alternative.me', 30),
  row('sentiment.a11y', 'Explore: Bitcoin sentiment', 'Bitcoin sentiment: {value} out of 100, {label}', 70),
  row('sentiment.label.extremeFear', 'Explore: Bitcoin sentiment', 'Extreme fear', 20),
  row('sentiment.label.fear', 'Explore: Bitcoin sentiment', 'Fear', 20),
  row('sentiment.label.neutral', 'Explore: Bitcoin sentiment', 'Neutral', 20),
  row('sentiment.label.greed', 'Explore: Bitcoin sentiment', 'Greed', 20),
  row('sentiment.label.extremeGreed', 'Explore: Bitcoin sentiment', 'Extreme greed', 20),
];
