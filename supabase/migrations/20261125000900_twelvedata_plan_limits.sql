-- Silver and crude oil are not available on Twelve Data's free plan (HTTP 403), and asking for them wasted
-- two of the eight credits every minute. They use the interim feed until the plan or provider changes.
update assets set quote_provider = 'yahoo', quote_symbol = case symbol when 'XAG/USD' then 'SI=F' else 'CL=F' end
where symbol in ('XAG/USD', 'USOIL');
