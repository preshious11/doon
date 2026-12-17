# Network-none lab: database-level release lock and repeatable snapshot behavior.
setup { create table release_snapshot_probe(id integer); }
teardown { drop table release_snapshot_probe; }
session a
step lock_a { select pg_advisory_lock(109,1); }
step unlock_a { select pg_advisory_unlock(109,1); }
step snapshot { begin isolation level repeatable read read only; select count(*) from release_snapshot_probe; }
step consistent { do $$ begin assert (select count(*) from release_snapshot_probe)=0; end $$; commit; }
session b
step rejected { do $$ begin assert not pg_try_advisory_lock(109,1); end $$; }
step recovered { do $$ begin assert pg_try_advisory_lock(109,1); perform pg_advisory_unlock(109,1); end $$; }
step insert_b { insert into release_snapshot_probe values(1); }
permutation lock_a rejected unlock_a recovered
permutation snapshot insert_b consistent
