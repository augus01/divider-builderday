-- Quién pagó cada boleta. null = la pagó el anfitrión.
alter table public.receipts add column paid_by uuid;
alter table public.receipts add constraint receipts_paid_by_fk
  foreign key (bill_id, paid_by) references public.bill_members(bill_id, user_id) on delete set null (paid_by);
create index receipts_paid_by_idx on public.receipts(bill_id, paid_by);

create function public.set_receipt_payer(p_receipt_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  current_bill public.bills;
begin
  select b.* into current_bill from public.bills b
    join public.receipts r on r.bill_id = b.id
    where r.id = p_receipt_id and b.host_id = auth.uid() for no key update of b;
  if not found then raise exception 'not host'; end if;
  if current_bill.status = 'closed' then raise exception 'bill closed'; end if;
  if not exists (
    select 1 from public.bill_members where bill_id = current_bill.id and user_id = p_user_id
  ) then raise exception 'not member'; end if;

  update public.receipts set paid_by = p_user_id where id = p_receipt_id;
end $$;

revoke execute on function public.set_receipt_payer(uuid, uuid) from public, anon;
grant execute on function public.set_receipt_payer(uuid, uuid) to authenticated;
