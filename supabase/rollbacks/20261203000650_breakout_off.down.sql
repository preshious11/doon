update vetting_settings set value = 'true', updated_at = now() where key = 'rule_enabled:breakout' and asset_class is null;
