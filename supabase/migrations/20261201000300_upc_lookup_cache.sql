-- =============================================================================
-- #242 audit Low (L1 remainder): photo suggestions only come from the server's
-- own UPCitemdb lookup.
--
-- Before: save_image_suggestions(p_org, p_item, p_urls) took the URLs from the
-- caller, so a catalog manager could store any https link and have the server
-- fetch it through the photo preview / approve routes (an image proxy).
--
-- Now: the server records each lookup result by barcode in
-- private.upc_lookups (written only by the service role, through
-- record_upc_lookup). The user-facing save_image_suggestions(p_org, p_item)
-- takes no URLs: it copies them from that record for the item's own barcode.
-- The record holds public catalogue data from UPCitemdb, keyed by barcode,
-- with no business id, so one lookup can serve every business that sells the
-- same product (fewer calls against the free 100-a-day quota).
-- =============================================================================

create table private.upc_lookups (
  upc_key   text primary key,
  urls      text[] not null default '{}',
  looked_at timestamptz not null default now(),
  constraint upc_lookups_urls_max check (cardinality(urls) <= 6)
);
revoke all on private.upc_lookups from public, anon, authenticated;
grant select, insert, update on private.upc_lookups to service_role;

-- Server only: store what UPCitemdb returned for a barcode (an empty list means "no photo found").
create or replace function public.record_upc_lookup(p_upc text, p_urls text[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_key text := private.upc_key(p_upc); u text;
begin
  if v_key is null then raise exception 'the UPC needs digits' using errcode = '22023'; end if;
  if p_urls is not null then
    if cardinality(p_urls) > 6 then raise exception 'at most 6 suggestions' using errcode = '22023'; end if;
    foreach u in array p_urls loop
      if u is null or u !~ '^https://[^\s"''<>]+$' or char_length(u) > 1000 then raise exception 'suggestions must be https links' using errcode = '22023'; end if;
    end loop;
  end if;
  insert into private.upc_lookups (upc_key, urls, looked_at) values (v_key, coalesce(p_urls, '{}'), now())
  on conflict (upc_key) do update set urls = excluded.urls, looked_at = excluded.looked_at;
end $$;
revoke all on function public.record_upc_lookup(text, text[]) from public, anon, authenticated;
grant execute on function public.record_upc_lookup(text, text[]) to service_role;

-- Server only: the stored result for a barcode, and how old it is (no row → nothing).
create or replace function public.get_upc_lookup(p_upc text)
returns table (urls text[], age_seconds bigint) language sql stable security definer set search_path = '' as $$
  select l.urls, extract(epoch from now() - l.looked_at)::bigint
    from private.upc_lookups l where l.upc_key = private.upc_key(p_upc)
$$;
revoke all on function public.get_upc_lookup(text) from public, anon, authenticated;
grant execute on function public.get_upc_lookup(text) to service_role;

-- The old form took URLs from the caller; it is removed.
drop function public.save_image_suggestions(uuid, uuid, text[]);

-- Catalog managers: put the looked-up photos for this product's barcode up for review
-- (or mark it "no photo found" when its barcode has no usable digits).
create or replace function public.save_image_suggestions(p_org uuid, p_item uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_upc text; v_urls text[];
begin
  perform private.ws_guard(p_org, 'wholesale.catalog.manage');
  select i.upc into v_upc from public.items i where i.id = p_item and i.organization_id = p_org;
  if not found then raise exception 'that item was not found' using errcode = '22023'; end if;
  -- A barcode with no usable digits ("N/A", "-", "000000") can't be looked up:
  -- mark it "no photo found" so the search moves on to the next product.
  if private.upc_key(v_upc) is null then
    update public.items set image_suggestions = null, image_review = 'none' where id = p_item and organization_id = p_org;
    return;
  end if;
  select l.urls into v_urls from private.upc_lookups l where l.upc_key = private.upc_key(v_upc);
  if not found then raise exception 'this barcode has not been looked up yet' using errcode = '22023'; end if;
  update public.items
     set image_suggestions = nullif(v_urls, '{}'),
         image_review = case when coalesce(cardinality(v_urls), 0) > 0 then 'ready' else 'none' end
   where id = p_item and organization_id = p_org;
end $$;
revoke all on function public.save_image_suggestions(uuid, uuid) from public, anon;
grant execute on function public.save_image_suggestions(uuid, uuid) to authenticated;
