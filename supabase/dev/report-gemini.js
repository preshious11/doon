// Read-only report: Gemini requests per day (from ai_requests) and the pipeline timeout rate per day (from pipeline_requests).
//   node supabase/dev/report-gemini.js
// Says plainly when a day reached the provider's limit (rate-limit answers, or 450 or more requests against the 500 a day of the free tier).
const { report } = require('./operator-connection');
report(async c => {
  const perDay = (await c.query("select day::text, sum(requests)::int requests, sum(ok)::int ok, sum(rate_limited)::int rate_limited from ai_requests_per_day group by day order by day desc limit 7")).rows;
  console.log('Gemini requests per day (UTC):');
  if (perDay.length === 0) console.log('  none recorded yet');
  for (const d of perDay) {
    const hit = d.rate_limited > 0 || d.requests >= 450;
    console.log(`  ${d.day}: ${d.requests} requests, ${d.ok} answered, ${d.rate_limited} refused for the rate limit${hit ? '  <-- THE DAILY LIMIT IS BEING REACHED' : ''}`);
  }
  const pipe = (await c.query('select day::text, calls, answered, timed_out, timed_out_percent from pipeline_timeout_report limit 7')).rows;
  console.log('Pipeline calls per day (UTC):');
  if (pipe.length === 0) console.log('  none recorded yet');
  for (const d of pipe) console.log(`  ${d.day}: ${d.calls} calls, ${d.answered} answered, ${d.timed_out} timed out (${d.timed_out_percent ?? '-'}%)`);
});
