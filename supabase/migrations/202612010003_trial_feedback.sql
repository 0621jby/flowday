begin;

create table public.trial_feedback (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  view text not null check (view in ('today', 'tasks', 'plan', 'goals', 'review', 'insights', 'settings')),
  message text not null check (char_length(btrim(message)) between 1 and 1200),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index trial_feedback_user_created_at on public.trial_feedback(user_id, created_at desc);
alter table public.trial_feedback enable row level security;
revoke all on public.trial_feedback from public, anon, authenticated;

create function public.flowday_submit_feedback(p_id uuid, p_view text, p_message text)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then raise exception 'UNAUTHENTICATED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 1284));
  if exists(select 1 from public.trial_feedback where user_id=actor and id=p_id) then
    return;
  end if;
  if (select count(*) from public.trial_feedback where user_id=actor and created_at>=now()-interval '1 day') >= 10 then
    raise exception 'FEEDBACK_RATE_LIMIT';
  end if;
  insert into public.trial_feedback(user_id, id, view, message)
    values (actor, p_id, p_view, btrim(p_message));
end $$;

revoke all on function public.flowday_submit_feedback(uuid, text, text) from public, anon, authenticated;
grant execute on function public.flowday_submit_feedback(uuid, text, text) to authenticated;

create or replace function public.flowday_privacy_export() returns jsonb
language sql stable security definer set search_path='' as $$
  select public.flowday_export() || jsonb_build_object('accountData',jsonb_build_object(
    'scheduleHistory',coalesce((select jsonb_agg(to_jsonb(s)-'user_id' order by s.revision) from public.schedule_history s where s.user_id=auth.uid()),'[]'),
    'aiUsage',coalesce((select jsonb_agg(to_jsonb(a)-'user_id'-'request_hash'-'result' order by a.created_at) from public.ai_requests a where a.user_id=auth.uid()),'[]'),
    'aiSuggestions',coalesce((select jsonb_agg(a.result-'token' order by a.created_at) from public.ai_requests a where a.user_id=auth.uid() and a.result is not null),'[]'),
    'feedback',coalesce((select jsonb_agg(to_jsonb(f)-'user_id' order by f.created_at, f.id) from public.trial_feedback f where f.user_id=auth.uid()),'[]'),
    'entitlements',public.flowday_access()))
$$;

commit;
