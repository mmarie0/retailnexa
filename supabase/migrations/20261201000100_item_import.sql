-- =============================================================================
-- Wholesale products: Excel import (add new, update existing, or both),
-- barcode-scanner lookups by UPC, and product photo suggestions to review.
-- No new tables: two columns on items, covered by the existing items RLS and grants.
-- =============================================================================

-- One key per barcode, however it was typed or scanned: digits only, leading
-- zeros dropped (a 12-digit UPC-A and its 13-digit EAN form match).
create or replace function private.upc_key(p text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select nullif(ltrim(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '0'), '')
$$;
revoke all on function private.upc_key(text) from public, anon;
grant execute on function private.upc_key(text) to authenticated;

create index items_org_upc_key_idx on public.items (organization_id, private.upc_key(upc)) where upc is not null;

alter table public.items
  -- Photo links found by a UPC lookup, waiting for the owner to pick one (https only, at most 6).
  add column image_suggestions text[] check (image_suggestions is null or cardinality(image_suggestions) <= 6),
  -- null: never looked up · pending: look up · ready: suggestions to review · none: nothing found · done: reviewed or has a photo
  add column image_review text check (image_review is null or image_review in ('pending', 'ready', 'none', 'done'));
-- items uses column grants (#182: cost stays hidden); new columns are granted by name.
grant select (image_suggestions, image_review) on public.items to authenticated;

-- ---------------------------------------------------------------------------
-- Bulk import. p_mode: 'add' (new products only), 'update' (existing only),
-- 'both'. A row matches an existing product by UPC, else by item number (SKU).
-- Only the columns present in a row are written; blank cells keep what's there.
-- Each row stands alone: a bad row is reported and the rest still go in.
-- ---------------------------------------------------------------------------
create or replace function public.import_items(p_org uuid, p_mode text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; v_line int; v_key text; v_sku text; v_ids uuid[]; v_id uuid;
  v_added int := 0; v_updated int := 0; v_skipped int := 0;
  v_problems jsonb := '[]'::jsonb; v_nprob int := 0;
  v_next int;
begin
  perform private.ws_guard(p_org, 'wholesale.catalog.manage');
  if p_mode is null or p_mode not in ('add', 'update', 'both') then raise exception 'pick add, update or both' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then
    raise exception 'a file can have 1 to 5,000 products' using errcode = '22023';
  end if;
  select coalesce(max(sort_order) + 1, 0) into v_next from public.items where organization_id = p_org;

  for r in select value from jsonb_array_elements(p_rows) loop
    v_line := coalesce(nullif(r ->> 'line', '')::int, 0);
    begin
      if r ? 'upc' and private.upc_key(r ->> 'upc') is null then raise exception 'the UPC needs digits' using errcode = '22023'; end if;
      if r ? 'upc' and (r ->> 'upc') ~ '[^0-9 -]' then raise exception 'the UPC can only have digits' using errcode = '22023'; end if;
      if r ? 'cost_cents' and (r ->> 'cost_cents')::bigint not between 0 and 10000000000 then raise exception 'cost must be zero or more' using errcode = '22023'; end if;
      if r ? 'price_cents' and (r ->> 'price_cents')::bigint not between 0 and 10000000000 then raise exception 'price must be zero or more' using errcode = '22023'; end if;
      v_key := private.upc_key(r ->> 'upc');
      v_sku := nullif(btrim(left(r ->> 'sku', 60)), '');
      v_ids := null;
      if v_key is not null then
        select array_agg(id) into v_ids from public.items where organization_id = p_org and private.upc_key(upc) = v_key;
      end if;
      if v_ids is null and v_sku is not null then
        select array_agg(id) into v_ids from public.items where organization_id = p_org and lower(sku) = lower(v_sku);
        -- Same item number, different saved barcode: report it rather than quietly change the barcode.
        if v_key is not null and exists (select 1 from public.items where id = any (v_ids) and upc is not null and private.upc_key(upc) <> v_key) then
          raise exception 'this item number belongs to a product with a different UPC' using errcode = '22023';
        end if;
      end if;
      if cardinality(v_ids) > 1 then raise exception 'more than one of your products has this UPC; fix those first' using errcode = '22023'; end if;
      v_id := v_ids[1];

      if v_id is not null then
        if p_mode = 'add' then
          v_skipped := v_skipped + 1;
          if v_nprob < 200 then v_problems := v_problems || jsonb_build_object('line', v_line, 'kind', 'skipped', 'message', 'already in your products'); v_nprob := v_nprob + 1; end if;
          continue;
        end if;
        if r ? 'name' and nullif(btrim(r ->> 'name'), '') is null then raise exception 'the name can''t be blank' using errcode = '22023'; end if;
        update public.items set
          name        = case when r ? 'name' then btrim(left(r ->> 'name', 160)) else name end,
          upc         = case when r ? 'upc' then left(regexp_replace(r ->> 'upc', '[^0-9]', '', 'g'), 40) else upc end,
          sku         = case when r ? 'sku' then v_sku else sku end,
          cost_cents  = case when r ? 'cost_cents' then (r ->> 'cost_cents')::bigint else cost_cents end,
          price_cents = case when r ? 'price_cents' then (r ->> 'price_cents')::bigint else price_cents end,
          vendor      = case when r ? 'vendor' then nullif(btrim(left(r ->> 'vendor', 120)), '') else vendor end,
          brand       = case when r ? 'brand' then nullif(btrim(left(r ->> 'brand', 60)), '') else brand end,
          category    = case when r ? 'category' then nullif(btrim(left(r ->> 'category', 60)), '') else category end,
          subcategory = case when r ? 'subcategory' then nullif(btrim(left(r ->> 'subcategory', 60)), '') else subcategory end
         where id = v_id;
        v_updated := v_updated + 1;
      else
        if p_mode = 'update' then
          v_skipped := v_skipped + 1;
          if v_nprob < 200 then v_problems := v_problems || jsonb_build_object('line', v_line, 'kind', 'skipped', 'message', 'no product with this UPC or item number'); v_nprob := v_nprob + 1; end if;
          continue;
        end if;
        if nullif(btrim(r ->> 'name'), '') is null then raise exception 'new products need a name' using errcode = '22023'; end if;
        insert into public.items (organization_id, name, upc, sku, cost_cents, price_cents, vendor, brand, category, subcategory, sort_order, created_by)
        values (p_org, btrim(left(r ->> 'name', 160)), nullif(left(regexp_replace(coalesce(r ->> 'upc', ''), '[^0-9]', '', 'g'), 40), ''), v_sku,
                coalesce((r ->> 'cost_cents')::bigint, 0), coalesce((r ->> 'price_cents')::bigint, 0),
                nullif(btrim(left(r ->> 'vendor', 120)), ''), nullif(btrim(left(r ->> 'brand', 60)), ''),
                nullif(btrim(left(r ->> 'category', 60)), ''), nullif(btrim(left(r ->> 'subcategory', 60)), ''), v_next, auth.uid())
        returning id into v_id;
        v_next := v_next + 1;
        v_added := v_added + 1;
      end if;
      -- Queue a photo lookup for products with a barcode and no photo yet.
      update public.items set image_review = 'pending'
       where id = v_id and upc is not null and image_path is null and image_review is null;
    exception
      when unique_violation then
        v_skipped := v_skipped + 1;
        if v_nprob < 200 then v_problems := v_problems || jsonb_build_object('line', v_line, 'kind', 'error', 'message', 'another product already has this item number'); v_nprob := v_nprob + 1; end if;
      when sqlstate '22023' or sqlstate '22P02' or sqlstate '22003' or sqlstate '23514' then
        v_skipped := v_skipped + 1;
        if v_nprob < 200 then v_problems := v_problems || jsonb_build_object('line', v_line, 'kind', 'error', 'message', sqlerrm); v_nprob := v_nprob + 1; end if;
    end;
  end loop;

  perform private.log_audit(p_org, 'user', 'items.imported', 'organization', p_org::text,
    jsonb_build_object('mode', p_mode, 'rows', jsonb_array_length(p_rows), 'added', v_added, 'updated', v_updated, 'skipped', v_skipped));
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'skipped', v_skipped, 'problems', v_problems);
end $$;
revoke all on function public.import_items(uuid, text, jsonb) from public, anon;
grant execute on function public.import_items(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Photo suggestions. The server looks up each barcode online and stores what
-- it found here; the owner then approves one, uploads their own, or skips.
-- ---------------------------------------------------------------------------
create or replace function public.save_image_suggestions(p_org uuid, p_item uuid, p_urls text[])
returns void language plpgsql security definer set search_path = '' as $$
declare u text;
begin
  perform private.ws_guard(p_org, 'wholesale.catalog.manage');
  if p_urls is not null then
    if cardinality(p_urls) > 6 then raise exception 'at most 6 suggestions' using errcode = '22023'; end if;
    foreach u in array p_urls loop
      if u is null or u !~ '^https://[^\s"''<>]+$' or char_length(u) > 1000 then raise exception 'suggestions must be https links' using errcode = '22023'; end if;
    end loop;
  end if;
  update public.items
     set image_suggestions = nullif(p_urls, '{}'),
         image_review = case when coalesce(cardinality(p_urls), 0) > 0 then 'ready' else 'none' end
   where id = p_item and organization_id = p_org;
  if not found then raise exception 'that item was not found' using errcode = '22023'; end if;
end $$;
revoke all on function public.save_image_suggestions(uuid, uuid, text[]) from public, anon;
grant execute on function public.save_image_suggestions(uuid, uuid, text[]) to authenticated;

-- Skip a product's suggestions ('done') or look again ('pending').
create or replace function public.set_image_review(p_org uuid, p_item uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.ws_guard(p_org, 'wholesale.catalog.manage');
  if p_status is null or p_status not in ('pending', 'done') then raise exception 'pick skip or look again' using errcode = '22023'; end if;
  update public.items set image_review = p_status, image_suggestions = case when p_status = 'done' then null else image_suggestions end
   where id = p_item and organization_id = p_org;
  if not found then raise exception 'that item was not found' using errcode = '22023'; end if;
end $$;
revoke all on function public.set_image_review(uuid, uuid, text) from public, anon;
grant execute on function public.set_image_review(uuid, uuid, text) to authenticated;

-- Setting a photo (approved suggestion or the owner's own upload) closes the review.
create or replace function public.set_item_image(p_org uuid, p_item uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.ws_guard(p_org, 'wholesale.catalog.manage');
  if p_path is not null then
    if p_path not like p_org::text || '/' || p_item::text || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'item-images' and o.name = p_path) then
      raise exception 'upload the photo first' using errcode = '22023';
    end if;
  end if;
  update public.items set image_path = p_path,
         image_review = case when p_path is not null then 'done' else image_review end,
         image_suggestions = case when p_path is not null then null else image_suggestions end
   where id = p_item and organization_id = p_org;
  if not found then raise exception 'that item was not found' using errcode = '22023'; end if;
end $$;

-- Queue products with a UPC and no photo that were never searched.
create or replace function public.queue_photo_lookups(p_org uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform private.ws_guard(p_org, 'wholesale.catalog.manage');
  update public.items set image_review = 'pending'
   where organization_id = p_org and upc is not null and image_path is null and image_review is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.queue_photo_lookups(uuid) from public, anon;
grant execute on function public.queue_photo_lookups(uuid) to authenticated;
