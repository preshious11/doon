-- Kill switch: stop NEW publishing of breakout signals. Open signals keep being tracked to their outcome; ema_cross and every timeframe stay on.
update vetting_settings set value = 'false', updated_at = now() where key = 'rule_enabled:breakout' and asset_class is null;
