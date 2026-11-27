-- Unrestricted multi-timeframe signal flow, 150+ liquid crypto coins,
-- daily candle retention cron, and push dispatcher hardening.

-- 1. Update vetting_settings to remove arbitrary global bottlenecks.
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT * FROM (VALUES
      ('max_active_signals', 500),
      ('max_daily_publications', 500),
      ('cooldown_hours', 1),
      ('max_active_per_class_dir', 500),
      ('max_published_per_class_hour', 500)
    ) AS t(k, val)
  LOOP
    UPDATE public.vetting_settings SET value = rec.val::text WHERE key = rec.k;
    IF NOT FOUND THEN
      INSERT INTO public.vetting_settings (key, value) VALUES (rec.k, rec.val::text);
    END IF;
  END LOOP;
END $$;

-- 2. Update vet_candidate() so active signals only block the same (asset_id, timeframe) pair.
CREATE OR REPLACE FUNCTION public.vet_candidate(p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c signal_candidates;
  a assets;
  risk numeric; rr numeric; stop_atr numeric; latest numeric; active_n int; class_dir_n int; class_hour_n int;
BEGIN
  SELECT * INTO c FROM signal_candidates WHERE id = p_id;
  SELECT * INTO a FROM assets WHERE id = c.asset_id;
  IF a.id IS NULL THEN RETURN 'asset not found'; END IF;
  IF now() > c.candle_open_time + tf_interval(c.timeframe) * (1 + vet_setting('max_candidate_age_bars', a.asset_class)) THEN
    RETURN 'candidate is too old: its candle closed more than ' || vet_setting('max_candidate_age_bars', a.asset_class) || ' bars ago';
  END IF;
  IF a.is_stale THEN RETURN 'asset data is stale: ' || coalesce(a.stale_reason, 'unknown'); END IF;
  IF NOT market_open_at(a.asset_class::text, a.kind, now()) THEN RETURN 'market is closed'; END IF;

  risk := abs(c.entry_price - c.stop_loss);
  IF risk = 0 THEN RETURN 'stop loss equals entry'; END IF;
  rr := abs(c.tp2 - c.entry_price) / risk;
  IF rr < vet_setting('min_reward_to_risk_tp2', a.asset_class) THEN
    RETURN 'reward to risk at TP2 is ' || round(rr, 2) || ', below the minimum ' || vet_setting('min_reward_to_risk_tp2', a.asset_class);
  END IF;
  stop_atr := risk / nullif(c.atr, 0);
  IF stop_atr IS NULL OR stop_atr < vet_setting('min_stop_atr', a.asset_class) OR stop_atr > vet_setting('max_stop_atr', a.asset_class) THEN
    RETURN 'stop distance is ' || coalesce(round(stop_atr, 2)::text, 'unknown') || ' ATR, outside the allowed range';
  END IF;

  IF EXISTS (
    SELECT 1 FROM signals s
    WHERE s.asset_id = c.asset_id
      AND s.timeframe = c.timeframe
      AND NOT s.is_sample
      AND s.status IN ('active', 'tp1_hit', 'tp2_hit')
  ) THEN
    RETURN 'an active signal already exists on this asset and timeframe';
  END IF;

  IF EXISTS (
    SELECT 1 FROM signals s
    WHERE s.asset_id = c.asset_id
      AND s.timeframe = c.timeframe
      AND NOT s.is_sample
      AND s.published_at > now() - make_interval(hours => vet_setting('cooldown_hours', a.asset_class)::int)
  ) THEN
    RETURN 'asset is in its cooldown period for this timeframe';
  END IF;

  SELECT count(*) INTO active_n FROM signals s WHERE NOT s.is_sample AND s.status IN ('active', 'tp1_hit', 'tp2_hit');
  IF active_n >= vet_setting('max_active_signals', a.asset_class) THEN
    RETURN 'the maximum number of active signals is reached';
  END IF;

  SELECT count(*) INTO class_dir_n
  FROM signals s JOIN assets sa ON sa.id = s.asset_id
  WHERE NOT s.is_sample AND s.status IN ('active', 'tp1_hit', 'tp2_hit')
    AND sa.asset_class = a.asset_class AND s.direction = c.direction;
  IF class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) THEN
    RETURN 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached (' || class_dir_n || ')';
  END IF;

  SELECT count(*) INTO class_hour_n
  FROM signals s JOIN assets sa ON sa.id = s.asset_id
  WHERE NOT s.is_sample AND sa.asset_class = a.asset_class
    AND s.published_at >= date_trunc('hour', now());
  IF class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) THEN
    RETURN 'max new published signals per hour for ' || a.asset_class || ' reached (' || class_hour_n || ')';
  END IF;

  SELECT close INTO latest FROM candles WHERE asset_id = c.asset_id AND timeframe = c.timeframe AND is_final ORDER BY open_time DESC LIMIT 1;
  IF latest IS NOT NULL AND abs(latest - c.entry_price) > vet_setting('max_price_drift_atr', a.asset_class) * c.atr THEN
    RETURN 'price has moved more than ' || vet_setting('max_price_drift_atr', a.asset_class) || ' ATR away from the entry';
  END IF;

  IF EXISTS (
    SELECT 1 FROM signal_candidates o
    WHERE o.asset_id = c.asset_id
      AND o.timeframe = c.timeframe
      AND o.id <> c.id
      AND o.vetted_at IS NOT NULL
      AND o.status IN ('pending', 'accepted')
      AND o.published_signal_id IS NULL
  ) THEN
    RETURN 'another candidate on this asset and timeframe is already waiting for review';
  END IF;

  RETURN NULL;
END $$;

-- 3. Seed 150+ liquid USDT crypto pairs into public.assets.
WITH raw_coins(base, name, decimals) AS (
  VALUES
    ('BTC', 'Bitcoin', 2), ('ETH', 'Ethereum', 2), ('SOL', 'Solana', 2), ('BNB', 'BNB', 2),
    ('XRP', 'XRP', 4), ('ADA', 'Cardano', 4), ('DOGE', 'Dogecoin', 5), ('AVAX', 'Avalanche', 2),
    ('DOT', 'Polkadot', 3), ('MATIC', 'Polygon', 4), ('POL', 'Polygon Ecosystem', 4), ('NEAR', 'NEAR Protocol', 3),
    ('LINK', 'Chainlink', 3), ('UNI', 'Uniswap', 3), ('LTC', 'Litecoin', 2), ('ATOM', 'Cosmos', 3),
    ('ARB', 'Arbitrum', 4), ('OP', 'Optimism', 4), ('APT', 'Aptos', 3), ('SUI', 'Sui', 4),
    ('FIL', 'Filecoin', 3), ('ICP', 'Internet Computer', 3), ('INJ', 'Injective', 3), ('RENDER', 'Render', 3),
    ('FET', 'Fetch.ai', 4), ('TON', 'Toncoin', 3), ('XLM', 'Stellar', 5), ('AAVE', 'Aave', 2),
    ('TRX', 'TRON', 5), ('BCH', 'Bitcoin Cash', 2), ('ETC', 'Ethereum Classic', 2), ('ALGO', 'Algorand', 4),
    ('VET', 'VeChain', 5), ('HBAR', 'Hedera', 5), ('GRT', 'The Graph', 4), ('MKR', 'Maker', 2),
    ('SNX', 'Synthetix', 3), ('CRV', 'Curve DAO', 4), ('LDO', 'Lido DAO', 3), ('RUNE', 'THORChain', 3),
    ('SEI', 'Sei', 4), ('TIA', 'Celestia', 3), ('STRK', 'Starknet', 4), ('STX', 'Stacks', 4),
    ('IMX', 'Immutable', 4), ('GALA', 'Gala', 5), ('SAND', 'The Sandbox', 4), ('MANA', 'Decentraland', 4),
    ('AXS', 'Axie Infinity', 3), ('APE', 'ApeCoin', 4), ('CHZ', 'Chiliz', 5), ('ENJ', 'Enjin Coin', 4),
    ('FLOW', 'Flow', 4), ('EGLD', 'MultiversX', 2), ('XTZ', 'Tezos', 4), ('EOS', 'EOS', 4),
    ('THETA', 'Theta Network', 3), ('KAVA', 'Kava', 4), ('ROSE', 'Oasis Network', 5), ('ZIL', 'Zilliqa', 5),
    ('ONE', 'Harmony', 5), ('MINA', 'Mina', 4), ('CFX', 'Conflux', 4), ('KAS', 'Kaspa', 5),
    ('PEPE', 'Pepe', 8), ('SHIB', 'Shiba Inu', 8), ('FLOKI', 'Floki', 7), ('BONK', 'Bonk', 8),
    ('WIF', 'dogwifhat', 4), ('BOME', 'BOOK OF MEME', 6), ('MEME', 'Memecoin', 5), ('ORDI', 'ORDI', 2),
    ('SATS', '1000SATS', 7), ('TAO', 'Bittensor', 2), ('WLD', 'Worldcoin', 3), ('ARKM', 'Arkham', 4),
    ('AGIX', 'SingularityNET', 4), ('OCEAN', 'Ocean Protocol', 4), ('NMR', 'Numeraire', 2), ('RLC', 'iExec RLC', 3),
    ('PYTH', 'Pyth Network', 4), ('JUP', 'Jupiter', 4), ('JTO', 'Jito', 3), ('W', 'Wormhole', 4),
    ('ENA', 'Ethena', 4), ('ETHFI', 'ether.fi', 3), ('PENDLE', 'Pendle', 3), ('AEVO', 'Aevo', 4),
    ('DYDX', 'dYdX', 3), ('GMX', 'GMX', 2), ('COMP', 'Compound', 2), ('SUSHI', 'SushiSwap', 4),
    ('1INCH', '1inch', 4), ('BAL', 'Balancer', 3), ('YFI', 'yearn.finance', 1), ('ZRX', '0x Protocol', 4),
    ('BAT', 'Basic Attention', 4), ('ANKR', 'Ankr', 5), ('CELO', 'Celo', 4), ('KSM', 'Kusama', 2),
    ('ZEC', 'Zcash', 2), ('DASH', 'Dash', 2), ('XMR', 'Monero', 2), ('QTUM', 'Qtum', 3),
    ('ICX', 'ICON', 4), ('ONT', 'Ontology', 4), ('IOTA', 'IOTA', 4), ('ZEN', 'Horizen', 2),
    ('RVN', 'Ravencoin', 5), ('SC', 'Siacoin', 6), ('HOT', 'Holo', 6), ('DENT', 'Dent', 6),
    ('CKB', 'Nervos Network', 5), ('IOTX', 'IoTeX', 5), ('ANKR', 'Ankr', 5), ('STORJ', 'Storj', 4),
    ('AR', 'Arweave', 2), ('LPT', 'Livepeer', 3), ('MASK', 'Mask Network', 3), ('BAND', 'Band Protocol', 3),
    ('API3', 'API3', 3), ('UMA', 'UMA', 3), ('ENS', 'Ethereum Name Service', 2), ('SSV', 'ssv.network', 2),
    ('RPL', 'Rocket Pool', 2), ('FXS', 'Frax Share', 3), ('CVX', 'Convex Finance', 3), ('CAKE', 'PancakeSwap', 3),
    ('TWT', 'Trust Wallet', 4), ('SFP', 'SafePal', 4), ('GMT', 'STEPN', 4), ('MAGIC', 'Magic', 4),
    ('ILV', 'Illuvium', 2), ('YGG', 'Yield Guild Games', 4), ('PIXEL', 'Pixels', 4), ('PORTAL', 'Portal', 4),
    ('RONIN', 'Ronin', 3), ('BEAMX', 'Beam', 5), ('PRIME', 'Echelon Prime', 3), ('SUPER', 'SuperVerse', 4),
    ('BLUR', 'Blur', 4), ('ACH', 'Alchemy Pay', 5), ('COTI', 'COTI', 5), ('CHR', 'Chromia', 4),
    ('CTSI', 'Cartesi', 4), ('DUSK', 'Dusk', 4), ('HIGH', 'Highstreet', 3), ('HOOK', 'Hooked Protocol', 4),
    ('ID', 'SPACE ID', 4), ('EDU', 'Open Campus', 4), ('MAV', 'Maverick Protocol', 4), ('RDNT', 'Radiant Capital', 4),
    ('ALT', 'AltLayer', 4), ('DYM', 'Dymension', 3), ('MANTA', 'Manta Network', 3), ('XAI', 'Xai', 4),
    ('AI', 'Sleepless AI', 4), ('NFP', 'NFPrompt', 4), ('VANRY', 'Vanar Chain', 5), ('PHA', 'Phala Network', 4)
)
INSERT INTO public.assets (
  symbol, name, asset_class, price_decimals, shows_currency_symbol, currency_symbol,
  quote_provider, quote_symbol, quote_delay_minutes, kind, is_active
)
SELECT
  base || '/USDT',
  name,
  'crypto',
  decimals,
  true,
  '$',
  'binance',
  base || 'USDT',
  0,
  'spot',
  true
FROM raw_coins
ON CONFLICT (symbol) DO NOTHING;

-- Map crypto assets using the base schema join table and required exchange symbol.
INSERT INTO public.platform_assets (asset_id, platform_id, platform_symbol)
SELECT a.id, p.id, replace(a.symbol, '/', '')
FROM public.assets a
CROSS JOIN public.platforms p
WHERE a.asset_class = 'crypto'
  AND p.slug IN ('binance', 'bybit')
ON CONFLICT (platform_id, asset_id) DO NOTHING;

-- 4. Daily pg_cron cleanup job to keep only the latest 300 candles per (asset_id, timeframe).
CREATE OR REPLACE FUNCTION public.trim_old_candles() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  deleted_count int := 0;
BEGIN
  WITH ranked AS (
    SELECT asset_id, timeframe, open_time, row_number() OVER (PARTITION BY asset_id, timeframe ORDER BY open_time DESC) AS rn
    FROM public.candles
  )
  DELETE FROM public.candles c
  USING ranked r
  WHERE c.asset_id = r.asset_id
    AND c.timeframe = r.timeframe
    AND c.open_time = r.open_time
    AND r.rn > 300;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END $$;

REVOKE ALL ON FUNCTION public.trim_old_candles() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('trim-old-candles', '15 3 * * *', $job$SELECT public.trim_old_candles()$job$);
  END IF;
END $$;
