-- "How results are counted": the page text lives in the backend and is versioned, so a change to a counting rule is a new version, not an edit.
create table results_method (
  version int primary key,
  title text not null,
  sections jsonb not null,            -- [{"heading": "...", "text": "..."}]
  created_at timestamptz not null default now()
);
alter table results_method enable row level security;
create policy results_method_read on results_method for select to authenticated using (true);
revoke all on results_method from anon, authenticated;
grant select on results_method to authenticated;

insert into results_method (version, title, sections) values (1, 'How results are counted', $json$[
  {"heading": "A win", "text": "A signal counts as a win when it reached its first target. It counts as a loss when it was stopped out before reaching that target."},
  {"heading": "What R means", "text": "R is the result measured in units of risk. 1R is the distance from the entry to the stop. A signal that reached target 2 before it was stopped counts as +2R: the highest target reached before the stop."},
  {"heading": "Stop and target in the same candle", "text": "A candle is one bar on the chart. When a stop and a target both fall inside the same candle, we cannot know which came first, so the stop counts first."},
  {"heading": "Expired signals", "text": "Every signal has a time limit. A signal that ran out of time is closed at the market price at that moment. If it had already reached a target, the result keeps the highest target reached. If it had not, it counts as 0R."},
  {"heading": "Cancelled and never entered", "text": "A signal is cancelled when the price moves away before it reaches the entry. A signal that never reached its entry has no result, so it is not counted as a win or a loss. We show how many there are, so nothing is hidden."},
  {"heading": "The final-exit number", "text": "The first target is easy to reach and then lose. So we also show what would have happened if every trade was held until it ended. A trade stopped out counts as -1R, even if it reached a target first. A trade that reached its last target counts as the R of that target. A trade that expired counts as the price at expiry, measured in R from the entry. The two numbers sit side by side so one cannot flatter the other."},
  {"heading": "Profit factor and the largest drop", "text": "Profit factor is the total of the winning R divided by the total of the losing R, using the final-exit result. When there are no losses yet it is not calculated. The largest drop is the biggest fall in R from a peak to the next low, in the order the signals closed."},
  {"heading": "Whose record this is", "text": "Your record counts the signals published after you joined, in your markets. A published signal is never edited after the fact. If a level was ever corrected, the signal history shows it."},
  {"heading": "Short records", "text": "Fewer than 30 finished signals is too few to say how the signals perform. Every percentage here is shown with the number of signals and the dates it covers."},
  {"heading": "The past and the future", "text": "Past results do not predict future results."}
]$json$::jsonb);
