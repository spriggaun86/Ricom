-- Restrict Data API table privileges to the minimum required by the current client.
-- Row Level Security remains enabled and continues to enforce per-user ownership.

revoke all privileges on all tables in schema public from anon, public, authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.strategies to authenticated;
grant select, insert, update on public.simulation_runs to authenticated;
grant select, insert on public.simulated_trades to authenticated;
grant select, insert on public.strategy_rule_tests to authenticated;
