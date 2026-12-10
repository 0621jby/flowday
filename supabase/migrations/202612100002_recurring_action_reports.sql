begin;

-- Instances use the existing task row and execution metadata. Keep report aggregation account-scoped.
create or replace function public.flowday_growth_period(first_day date,last_day date,settlement date,zone text) returns jsonb
language sql stable security definer set search_path='' as $$
  with event_rows as materialized (
    select e.task_id,e.type,e.seconds,e.occurred_at at time zone zone local_at
    from public.execution_events e where e.user_id=auth.uid() and e.occurred_at>=first_day::timestamp at time zone zone
      and e.occurred_at<(last_day+1)::timestamp at time zone zone and e.type in ('complete','focus')
  ), history as materialized (
    select h.type,h.payload,h.task_id,h.at from public.execution_history h where h.user_id=auth.uid()
      and h.at>=first_day::timestamp at time zone zone and h.at<(last_day+1)::timestamp at time zone zone
  ), samples as materialized (
    select distinct on (task_id) task_id,payload->>'kind' kind,(payload->>'estimate')::numeric estimate,
      coalesce(payload->>'sampleFocusSeconds',payload->>'focusSeconds')::numeric/60 focus
    from history where type='complete' and payload->>'completeCoverage'='true'
      and (payload->>'estimate')::numeric>0 and coalesce(payload->>'sampleFocusSeconds',payload->>'focusSeconds')::numeric>0
    order by task_id,at desc
  ), planned as (
    select distinct h.task_id,(h.payload->>'to')::date as plan_day from public.execution_history h where h.user_id=auth.uid() and h.type='commit'
      and h.payload->>'to' between first_day::text and least(last_day,settlement-1)::text
  )
  select jsonb_build_object('first',first_day,'last',last_day,
    'completed',(select count(*) from event_rows where type='complete'),
    'repeatCompleted',(select count(distinct task_id) from event_rows where type='complete' and task_id like 'repeat:%'),
    'repeatSkipped',(select count(distinct task_id) from history where type='abandon' and payload ? 'occurrence'),
    'habitDays',(select count(distinct local_at::date) from event_rows where type='complete' and task_id like 'repeat:%'),
    'activeDays',(select count(distinct local_at::date) from event_rows where type='complete' or seconds>0),
    'habitGoals',coalesce((select jsonb_agg(title order by title) from (
      select distinct g.title from event_rows e
      join public.tasks t on t.user_id=auth.uid() and t.id=e.task_id and t.execution ? 'occurrence'
      join public.goals g on g.user_id=t.user_id and g.id=t.goal_id
      where e.type='complete' order by g.title limit 3
    ) completed_goals),'[]'),
    'focusMinutes',(select round(coalesce(sum(seconds),0)/60) from event_rows where type='focus'),
    'elapsedMinutes',(select round(coalesce(sum((payload->>'elapsedSeconds')::numeric),0)/60) from history),
    'postponements',(select count(*) from history where type='defer'),
    'pauses',(select count(*) from history where type='pause'),
    'samples',(select count(*) from samples),
    'estimateError',(select case when count(*)>=5 then round((percentile_cont(.5) within group(order by abs(focus-estimate)/estimate)*100)::numeric) end from samples),
    'planned',(select count(*) from planned),
    'matched',(select count(*) from planned p where exists(select 1 from event_rows e where e.type='complete' and e.task_id=p.task_id and e.local_at::date=p.plan_day)),
    'periods',(select jsonb_agg(jsonb_build_object('label',label,
      'completed',(select count(*) from event_rows where type='complete' and extract(hour from local_at)>=lo and extract(hour from local_at)<hi),
      'focusMinutes',(select round(coalesce(sum(seconds),0)/60) from event_rows where type='focus' and extract(hour from local_at)>=lo and extract(hour from local_at)<hi)) order by lo)
      from (values ('上午',0,12),('下午',12,18),('晚上',18,24)) p(label,lo,hi)),
    'categories',(select jsonb_agg(jsonb_build_object('kind',k.id,'label',k.label,
      'samples',(select count(*) from samples s where s.kind=k.id),
      'typicalMinutes',(select case when count(*)>=5 then round((percentile_cont(.5) within group(order by focus))::numeric) end from samples s where s.kind=k.id),
      'delays',(select count(*) from history h where h.type='defer' and h.payload->>'kind'=k.id),
      'completed',(select count(*) from history h where h.type='complete' and h.payload->>'kind'=k.id)))
      from (values ('study','学习'),('project','项目'),('admin','事务'),('routine','日常')) k(id,label)))
$$;

create or replace function public.flowday_goal_progress() returns jsonb
language sql stable security definer set search_path='' as $$
  with owned as materialized (
    select id,goal_id,status,execution from public.tasks where user_id=auth.uid()
  ), parents as (
    select distinct execution->>'parentId' id from owned where execution ? 'parentId'
  ), counts as (
    select t.goal_id, count(*) filter (where t.status='done' and not coalesce(t.execution ? 'occurrence',false)) completed,
      count(*) filter (where not coalesce(t.execution ? 'occurrence',false)) total,
      count(distinct t.execution#>>'{occurrence,date}') filter (where t.status='done') habit_days
    from owned t left join parents p on p.id=t.id
    where t.goal_id is not null and p.id is null and not coalesce(t.execution ? 'abandonedAt',false) and not coalesce(t.execution ? 'recurrence',false)
    group by t.goal_id
  )
  select coalesce(jsonb_object_agg(goal_id,jsonb_build_object('completed',completed,'total',total,'habitDays',habit_days)),'{}')
  from counts
$$;

commit;
