-- Charts come from TradingView, which uses assets.tv_symbol, so the separate chart ticker is not needed.
alter table assets drop column chart_symbol;
