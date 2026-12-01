begin;

alter table public.user_preferences
  drop constraint user_preferences_capacity_check,
  add constraint user_preferences_capacity_check check (capacity between 30 and 1440);

commit;
