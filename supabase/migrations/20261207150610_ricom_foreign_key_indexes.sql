-- Indexes on the core tables. Reconstructed from the live schema; idempotent.
-- Same version number as the production migration "ricom_foreign_key_indexes".

create index if not exists strategies_user_updated_idx on public.strategies (user_id, updated_at desc);
create index if not exists simulation_runs_user_created_idx on public.simulation_runs (user_id, created_at desc);
create index if not exists simulation_runs_strategy_id_idx on public.simulation_runs (strategy_id);
create index if not exists simulated_trades_run_sequence_idx on public.simulated_trades (run_id, sequence_number);
create index if not exists simulated_trades_user_id_idx on public.simulated_trades (user_id);
