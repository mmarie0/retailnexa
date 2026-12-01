-- #238 follow-up (Auditor L4): a non-numeric "line" value on one row used to
-- abort the whole import, because the cast ran outside the per-row block.
-- Now a bad or missing line number is read as 0 and the rows are still
-- imported one by one. Same signature, so existing grants are kept; they are
-- restated below anyway.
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
    v_line := case when jsonb_typeof(r) = 'object' and (r ->> 'line') ~ '^[0-9]{1,9}$' then (r ->> 'line')::int else 0 end;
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
