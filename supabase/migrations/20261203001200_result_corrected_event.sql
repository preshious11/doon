-- Fix pass: a visible "result corrected" event kind.
alter type signal_event_kind add value if not exists 'result_corrected';
