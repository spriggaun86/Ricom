-- Context columns recorded with each rule test. The client writes all four on every insert and
-- the Spriggo function filters on them. Reconstructed from the live schema; idempotent.
-- Same version number as the production migration "add_backtest_context_columns".

alter table public.strategy_rule_tests add column if not exists rule_type text;
alter table public.strategy_rule_tests add column if not exists strategy_name text;
alter table public.strategy_rule_tests add column if not exists market_symbol text;
alter table public.strategy_rule_tests add column if not exists source_mode text;
