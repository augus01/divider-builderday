revoke execute on function public.is_member(uuid) from anon, public;
revoke execute on function public.is_host(uuid) from anon, public;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_host(uuid) to authenticated;
