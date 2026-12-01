begin;

create or replace function public.flowday_access() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('plan',p.id,'aiPerMinute',p.ai_per_minute,'aiPerDay',p.ai_per_day,
    'advancedGrowth',p.advanced_growth,'personalization',p.personalization,'extras',p.extras,
    'aiEnabled',true,
    'usedToday',u.requests,'providerCallsToday',u.calls,'inputTokensToday',u.input_tokens,
    'outputTokensToday',u.output_tokens,'estimatedCostToday',u.known_cost,'unknownUsageToday',u.unknown_usage)
  from public.plan_policies p
  cross join lateral (
    select count(*) requests,coalesce(sum(a.provider_calls),0) calls,coalesce(sum(a.input_tokens),0) input_tokens,
      coalesce(sum(a.output_tokens),0) output_tokens,sum(a.estimated_cost_usd) known_cost,
      count(*) filter(where a.provider<>'mock' and (a.estimated_cost_usd is null or a.provider_calls is null)) unknown_usage
    from public.ai_requests a where a.user_id=auth.uid() and a.created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'
  ) u where auth.uid() is not null and p.id=coalesce((select a.plan_id from public.account_plans a where a.user_id=auth.uid()),'free')
$$;

commit;
