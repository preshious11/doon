-- One short lesson for every rule the collector can use, written in plain words. A change is a new version, never an edit.
-- The body is paragraphs; a line that starts with "## " is a heading.
create table rule_lessons (
  rule text not null,
  version int not null,
  title text not null,
  body text not null,
  reading_minutes int not null check (reading_minutes >= 1),
  created_at timestamptz not null default now(),
  primary key (rule, version)
);
alter table rule_lessons enable row level security;
create policy rule_lessons_read on rule_lessons for select to authenticated using (true);
revoke all on rule_lessons from anon, authenticated;
grant select on rule_lessons to authenticated;

create view rule_lessons_current as
select distinct on (rule) rule, version, title, body, reading_minutes
from rule_lessons order by rule, version desc;
grant select on rule_lessons_current to authenticated;
revoke all on rule_lessons_current from anon;

insert into rule_lessons (rule, version, title, body, reading_minutes) values
('ema_cross', 1, 'EMA cross: when a fast average crosses a slow one', $lesson$## What it is
An EMA, short for exponential moving average, is the average price over a set number of candles, with the newest candles counting a little more. A candle is one bar on the chart. It shows how the price moved during one period, such as an hour.

This rule uses two averages: a fast one over 20 candles and a slow one over 50. When the fast average crosses above the slow one, the rule gives a buy signal. When it crosses below, it gives a sell signal.

## What to look for on a chart
Add two EMA lines to the chart, one set to 20 and one set to 50. Then look for the point where the two lines cross.

Before the cross, the fast line sits on one side of the slow line. After it, the fast line sits on the other side. The signal's entry, stop and targets are set from the price around that moment. The stop is the price where the idea is treated as wrong, and the targets are the prices where the signal counts as reached.

## What it cannot tell you
A cross only says that recent prices have moved differently from older prices. It does not say how far the price will go, or whether it will keep going at all.

It cannot see news. It cannot tell a real change of direction from a short wobble. It also says nothing about how many people are trading, or why the price moved.

## Where the idea fails
The averages follow the price, so they react late. By the time they cross, part of the move has often already happened.

When the market moves sideways, the two lines cross back and forth again and again. Each cross can end at the stop. Sudden news can also push the price through the stop within seconds.

Treat each signal as one idea that can be wrong. The stop is there so that a wrong idea costs a known amount. No rule removes the risk of losing.$lesson$, 2),
('breakout', 1, 'Breakout: when price closes beyond its recent range', $lesson$## What it is
A breakout is when the price leaves the range it has been moving in. A range is the space between the highest and the lowest price over a recent stretch of time.

This rule looks at the last 20 candles. A candle is one bar on the chart, showing how the price moved during one period, such as an hour. If a candle closes above the highest price of those 20 candles, the rule gives a buy signal. If one closes below the lowest price, it gives a sell signal. A close is the price at the end of the candle.

## What to look for on a chart
Draw two flat lines, one at the highest price and one at the lowest price of the last 20 candles. Together they make a box around the recent movement.

A breakout is a candle that closes outside the box. A candle that only pokes out with a thin tail and closes back inside does not count. The close matters because a brief spike is easy to produce, and a close is harder to fake.

## What it cannot tell you
It cannot tell you whether the move will continue. It only says the price has left its recent range.

It does not know why the price moved. It cannot tell steady buying or selling from a thin move made by only a few traders. It cannot see news that has not happened yet.

## Where the idea fails
Many breakouts fall back into the range within a few candles. This is called a false breakout, and it is a common way for the stop to be hit.

A very narrow range gives many weak breakouts, because small moves are enough to leave it. Big news can also make one large candle that overshoots and then reverses.

A signal from this rule is one idea, not a forecast. Losses will happen. The stop limits what each one costs.$lesson$, 2);
