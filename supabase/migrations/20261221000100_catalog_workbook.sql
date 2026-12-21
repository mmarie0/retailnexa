-- Wholesale catalog workbook re-upload. Catalog managers apply Items (and, with
-- customers.manage, Customers) matched by id inside this business, or by SKU
-- when id is blank. Ids from another business are rejected. Missing rows are
-- never deleted. organization_id, created_at and item ids are never rewritten.
-- Stock on hand is not changed on existing products.

create or replace function public.apply_catalog_workbook(p_org uuid, p_items jsonb, p_customers jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; v_line int; v_id uuid; v_sku text; v_ids uuid[]; v_cur public.items; v_cust public.customers;
  v_added int := 0; v_updated int := 0; v_unchanged int := 0; v_skipped int := 0;
  v_c_added int := 0; v_c_updated int := 0; v_c_unchanged int := 0; v_c_skipped int := 0;
  v_problems jsonb := '[]'::jsonb; v_nprob int := 0;
  v_next int; v_name text; v_upc text; v_cost bigint; v_price bigint; v_qty numeric;
  v_tier uuid; v_email text; v_changed boolean;
begin
  perform private.ws_guard(p_org, 'wholesale.catalog.manage');
  if p_items is null then p_items := '[]'::jsonb; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 5000 then
    raise exception 'a file can have up to 5,000 products' using errcode = '22023';
  end if;
  if p_customers is not null then
    perform private.ws_guard(p_org, 'wholesale.customers.manage');
    if jsonb_typeof(p_customers) is distinct from 'array' or jsonb_array_length(p_customers) > 5000 then
      raise exception 'a file can have up to 5,000 customers' using errcode = '22023';
    end if;
  end if;
  if jsonb_array_length(p_items) = 0 and (p_customers is null or jsonb_array_length(p_customers) = 0) then
    raise exception 'nothing to apply' using errcode = '22023';
  end if;

  select coalesce(max(sort_order) + 1, 0) into v_next from public.items where organization_id = p_org;

  for r in select value from jsonb_array_elements(p_items) loop
    v_line := case when jsonb_typeof(r) = 'object' and (r ->> 'line') ~ '^[0-9]{1,9}$' then (r ->> 'line')::int else 0 end;
    begin
      if jsonb_typeof(r) is distinct from 'object' then raise exception 'this row couldn’t be saved' using errcode = '22023'; end if;
      -- Never take organization_id, created_at or a caller-chosen new id as authority.
      v_id := null;
      if nullif(btrim(r ->> 'id'), '') is not null then
        if (r ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          raise exception 'that id is not a product in this business' using errcode = '22023';
        end if;
        v_id := (r ->> 'id')::uuid;
        select * into v_cur from public.items where id = v_id and organization_id = p_org;
        if not found then raise exception 'that id is not a product in this business' using errcode = '22023'; end if;
      end if;

      if r ? 'upc' and nullif(btrim(r ->> 'upc'), '') is not null then
        if private.upc_key(r ->> 'upc') is null then raise exception 'the UPC needs digits' using errcode = '22023'; end if;
        if (r ->> 'upc') ~ '[^0-9 -]' then raise exception 'the UPC can only have digits' using errcode = '22023'; end if;
      end if;
      if r ? 'cost_cents' and (r ->> 'cost_cents')::bigint not between 0 and 10000000000 then raise exception 'cost must be zero or more' using errcode = '22023'; end if;
      if r ? 'price_cents' and (r ->> 'price_cents')::bigint not between 0 and 10000000000 then raise exception 'price must be zero or more' using errcode = '22023'; end if;
      if r ? 'case_pack' and nullif(r ->> 'case_pack', '') is not null and (r ->> 'case_pack')::int not between 1 and 100000 then
        raise exception 'case pack must be 1 to 100000' using errcode = '22023';
      end if;

      v_sku := case when r ? 'sku' then nullif(btrim(left(r ->> 'sku', 60)), '') else null end;
      v_upc := case when r ? 'upc' then nullif(left(regexp_replace(coalesce(r ->> 'upc', ''), '[^0-9]', '', 'g'), 40), '') else null end;

      if v_id is null then
        v_ids := null;
        if v_sku is not null then
          select array_agg(id) into v_ids from public.items where organization_id = p_org and lower(sku) = lower(v_sku);
        elsif v_upc is not null then
          select array_agg(id) into v_ids from public.items where organization_id = p_org and private.upc_key(upc) = private.upc_key(v_upc);
        end if;
        if cardinality(v_ids) > 1 then raise exception 'more than one of your products has this SKU; fix those first' using errcode = '22023'; end if;
        v_id := v_ids[1];
        if v_id is not null then
          select * into v_cur from public.items where id = v_id and organization_id = p_org;
        end if;
      end if;

      if v_id is not null then
        if r ? 'name' and nullif(btrim(r ->> 'name'), '') is null then raise exception 'the name can''t be blank' using errcode = '22023'; end if;
        v_name := case when r ? 'name' then btrim(left(r ->> 'name', 160)) else v_cur.name end;
        v_cost := case when r ? 'cost_cents' then (r ->> 'cost_cents')::bigint else v_cur.cost_cents end;
        v_price := case when r ? 'price_cents' then (r ->> 'price_cents')::bigint else v_cur.price_cents end;
        v_changed := v_name is distinct from v_cur.name
          or (r ? 'sku' and v_sku is distinct from v_cur.sku)
          or (r ? 'upc' and v_upc is distinct from v_cur.upc)
          or (r ? 'brand' and nullif(btrim(left(r ->> 'brand', 60)), '') is distinct from v_cur.brand)
          or (r ? 'category' and nullif(btrim(left(r ->> 'category', 60)), '') is distinct from v_cur.category)
          or (r ? 'subcategory' and nullif(btrim(left(r ->> 'subcategory', 60)), '') is distinct from v_cur.subcategory)
          or (r ? 'vendor' and nullif(btrim(left(r ->> 'vendor', 120)), '') is distinct from v_cur.vendor)
          or (r ? 'bin' and nullif(btrim(left(r ->> 'bin', 30)), '') is distinct from v_cur.bin)
          or (r ? 'unit' and nullif(btrim(left(r ->> 'unit', 20)), '') is distinct from v_cur.unit)
          or v_cost is distinct from v_cur.cost_cents
          or v_price is distinct from v_cur.price_cents
          or (r ? 'case_pack' and nullif(r ->> 'case_pack', '')::int is distinct from v_cur.case_pack)
          or (r ? 'is_active' and coalesce((r ->> 'is_active')::boolean, true) is distinct from v_cur.is_active)
          or (r ? 'reorder_at' and nullif(r ->> 'reorder_at', '')::numeric is distinct from v_cur.reorder_at)
          or (r ? 'reorder_qty' and nullif(r ->> 'reorder_qty', '')::numeric is distinct from v_cur.reorder_qty);
        if not v_changed then
          v_unchanged := v_unchanged + 1;
        else
          update public.items set
            name        = v_name,
            sku         = case when r ? 'sku' then v_sku else sku end,
            upc         = case when r ? 'upc' then v_upc else upc end,
            brand       = case when r ? 'brand' then nullif(btrim(left(r ->> 'brand', 60)), '') else brand end,
            category    = case when r ? 'category' then nullif(btrim(left(r ->> 'category', 60)), '') else category end,
            subcategory = case when r ? 'subcategory' then nullif(btrim(left(r ->> 'subcategory', 60)), '') else subcategory end,
            vendor      = case when r ? 'vendor' then nullif(btrim(left(r ->> 'vendor', 120)), '') else vendor end,
            bin         = case when r ? 'bin' then nullif(btrim(left(r ->> 'bin', 30)), '') else bin end,
            unit        = case when r ? 'unit' then nullif(btrim(left(r ->> 'unit', 20)), '') else unit end,
            cost_cents  = v_cost,
            price_cents = v_price,
            case_pack   = case when r ? 'case_pack' then nullif(r ->> 'case_pack', '')::int else case_pack end,
            is_active   = case when r ? 'is_active' then coalesce((r ->> 'is_active')::boolean, true) else is_active end,
            reorder_at  = case when r ? 'reorder_at' then nullif(r ->> 'reorder_at', '')::numeric else reorder_at end,
            reorder_qty = case when r ? 'reorder_qty' then nullif(r ->> 'reorder_qty', '')::numeric else reorder_qty end
           where id = v_id and organization_id = p_org;
          -- qty, organization_id, created_at and id stay as they are.
          v_updated := v_updated + 1;
        end if;
      else
        if nullif(btrim(r ->> 'name'), '') is null then raise exception 'new products need a name' using errcode = '22023'; end if;
        v_qty := coalesce(nullif(r ->> 'qty', '')::numeric, 0);
        if v_qty < 0 or v_qty > 100000000 or round(v_qty, 3) <> v_qty then raise exception 'starting quantity must be zero or more' using errcode = '22023'; end if;
        insert into public.items (organization_id, name, upc, sku, cost_cents, price_cents, vendor, brand, category, subcategory,
                                  bin, unit, case_pack, reorder_at, reorder_qty, is_active, sort_order, created_by)
        values (p_org, btrim(left(r ->> 'name', 160)), v_upc, v_sku,
                coalesce((r ->> 'cost_cents')::bigint, 0), coalesce((r ->> 'price_cents')::bigint, 0),
                nullif(btrim(left(r ->> 'vendor', 120)), ''), nullif(btrim(left(r ->> 'brand', 60)), ''),
                nullif(btrim(left(r ->> 'category', 60)), ''), nullif(btrim(left(r ->> 'subcategory', 60)), ''),
                nullif(btrim(left(r ->> 'bin', 30)), ''), nullif(btrim(left(r ->> 'unit', 20)), ''),
                nullif(r ->> 'case_pack', '')::int, nullif(r ->> 'reorder_at', '')::numeric, nullif(r ->> 'reorder_qty', '')::numeric,
                coalesce((r ->> 'is_active')::boolean, true), v_next, auth.uid())
        returning id into v_id;
        v_next := v_next + 1;
        if v_qty <> 0 then perform private.ws_move(p_org, v_id, v_qty, 'start', 'Starting quantity', null); end if;
        v_added := v_added + 1;
      end if;
      update public.items set image_review = 'pending'
       where id = v_id and organization_id = p_org and upc is not null and image_path is null and image_review is null;
    exception
      when unique_violation then
        v_skipped := v_skipped + 1;
        if v_nprob < 200 then v_problems := v_problems || jsonb_build_object('sheet', 'Items', 'line', v_line, 'kind', 'error', 'message', 'another product already has this item number'); v_nprob := v_nprob + 1; end if;
      when sqlstate '22023' or sqlstate '22P02' or sqlstate '22003' or sqlstate '23514' then
        v_skipped := v_skipped + 1;
        if v_nprob < 200 then v_problems := v_problems || jsonb_build_object('sheet', 'Items', 'line', v_line, 'kind', 'error', 'message', sqlerrm); v_nprob := v_nprob + 1; end if;
    end;
  end loop;

  if p_customers is not null then
    for r in select value from jsonb_array_elements(p_customers) loop
      v_line := case when jsonb_typeof(r) = 'object' and (r ->> 'line') ~ '^[0-9]{1,9}$' then (r ->> 'line')::int else 0 end;
      begin
        if jsonb_typeof(r) is distinct from 'object' then raise exception 'this row couldn’t be saved' using errcode = '22023'; end if;
        v_id := null;
        if nullif(btrim(r ->> 'id'), '') is not null then
          if (r ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
            raise exception 'that id is not a customer in this business' using errcode = '22023';
          end if;
          v_id := (r ->> 'id')::uuid;
          select * into v_cust from public.customers where id = v_id and organization_id = p_org;
          if not found then raise exception 'that id is not a customer in this business' using errcode = '22023'; end if;
        elsif nullif(btrim(r ->> 'name'), '') is not null then
          select array_agg(id) into v_ids from public.customers where organization_id = p_org and lower(name) = lower(btrim(r ->> 'name'));
          if cardinality(v_ids) = 1 then
            v_id := v_ids[1];
            select * into v_cust from public.customers where id = v_id and organization_id = p_org;
          end if;
        end if;

        v_email := case when r ? 'email' then nullif(lower(btrim(r ->> 'email')), '') else null end;
        if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'that email doesn''t look right' using errcode = '22023'; end if;
        v_tier := null;
        if r ? 'tier_id' and nullif(r ->> 'tier_id', '') is not null then
          v_tier := (r ->> 'tier_id')::uuid;
          if not exists (select 1 from public.price_tiers where id = v_tier and organization_id = p_org) then
            raise exception 'pick one of your price tiers' using errcode = '22023';
          end if;
        end if;
        if r ? 'terms' and (r ->> 'terms')::int not between 0 and 365 then raise exception 'terms are 0 to 365 days' using errcode = '22023'; end if;
        if r ? 'credit_limit_cents' and nullif(r ->> 'credit_limit_cents', '') is not null
           and (r ->> 'credit_limit_cents')::bigint not between 0 and 100000000000 then
          raise exception 'credit limit must be zero or more' using errcode = '22023';
        end if;

        if v_id is not null then
          if r ? 'name' and nullif(btrim(r ->> 'name'), '') is null then raise exception 'the name can''t be blank' using errcode = '22023'; end if;
          v_changed := (r ? 'name' and btrim(left(r ->> 'name', 120)) is distinct from v_cust.name)
            or (r ? 'contact' and nullif(btrim(left(r ->> 'contact', 80)), '') is distinct from v_cust.contact)
            or (r ? 'email' and v_email is distinct from v_cust.email)
            or (r ? 'phone' and nullif(btrim(left(r ->> 'phone', 40)), '') is distinct from v_cust.phone)
            or (r ? 'address' and nullif(btrim(left(r ->> 'address', 300)), '') is distinct from v_cust.address)
            or (r ? 'ship_address' and nullif(btrim(left(r ->> 'ship_address', 300)), '') is distinct from v_cust.ship_address)
            or (r ? 'terms' and (r ->> 'terms')::int is distinct from v_cust.terms)
            or (r ? 'tier_id' and v_tier is distinct from v_cust.tier_id)
            or (r ? 'credit_limit_cents' and nullif(r ->> 'credit_limit_cents', '')::bigint is distinct from v_cust.credit_limit_cents)
            or (r ? 'tax_exempt' and coalesce((r ->> 'tax_exempt')::boolean, false) is distinct from v_cust.tax_exempt)
            or (r ? 'resale_cert' and nullif(btrim(left(r ->> 'resale_cert', 60)), '') is distinct from v_cust.resale_cert)
            or (r ? 'cert_expiry' and nullif(r ->> 'cert_expiry', '')::date is distinct from v_cust.cert_expiry)
            or (r ? 'auto_email' and coalesce((r ->> 'auto_email')::boolean, false) is distinct from v_cust.auto_email)
            or (r ? 'on_hold' and coalesce((r ->> 'on_hold')::boolean, false) is distinct from v_cust.on_hold)
            or (r ? 'notes' and nullif(btrim(left(r ->> 'notes', 1000)), '') is distinct from v_cust.notes)
            or (r ? 'is_active' and coalesce((r ->> 'is_active')::boolean, true) is distinct from v_cust.is_active);
          if not v_changed then
            v_c_unchanged := v_c_unchanged + 1;
          else
            update public.customers set
              name = case when r ? 'name' then btrim(left(r ->> 'name', 120)) else name end,
              contact = case when r ? 'contact' then nullif(btrim(left(r ->> 'contact', 80)), '') else contact end,
              email = case when r ? 'email' then v_email else email end,
              phone = case when r ? 'phone' then nullif(btrim(left(r ->> 'phone', 40)), '') else phone end,
              address = case when r ? 'address' then nullif(btrim(left(r ->> 'address', 300)), '') else address end,
              ship_address = case when r ? 'ship_address' then nullif(btrim(left(r ->> 'ship_address', 300)), '') else ship_address end,
              terms = case when r ? 'terms' then (r ->> 'terms')::int else terms end,
              tier_id = case when r ? 'tier_id' then v_tier else tier_id end,
              credit_limit_cents = case when r ? 'credit_limit_cents' then nullif(r ->> 'credit_limit_cents', '')::bigint else credit_limit_cents end,
              tax_exempt = case when r ? 'tax_exempt' then coalesce((r ->> 'tax_exempt')::boolean, false) else tax_exempt end,
              resale_cert = case when r ? 'resale_cert' then nullif(btrim(left(r ->> 'resale_cert', 60)), '') else resale_cert end,
              cert_expiry = case when r ? 'cert_expiry' then nullif(r ->> 'cert_expiry', '')::date else cert_expiry end,
              auto_email = case when r ? 'auto_email' then coalesce((r ->> 'auto_email')::boolean, false) else auto_email end,
              on_hold = case when r ? 'on_hold' then coalesce((r ->> 'on_hold')::boolean, false) else on_hold end,
              notes = case when r ? 'notes' then nullif(btrim(left(r ->> 'notes', 1000)), '') else notes end,
              is_active = case when r ? 'is_active' then coalesce((r ->> 'is_active')::boolean, true) else is_active end
             where id = v_id and organization_id = p_org;
            v_c_updated := v_c_updated + 1;
          end if;
        else
          if nullif(btrim(r ->> 'name'), '') is null then raise exception 'new customers need a business name' using errcode = '22023'; end if;
          insert into public.customers (organization_id, name, contact, email, phone, address, ship_address, terms, tier_id,
                                        credit_limit_cents, tax_exempt, resale_cert, cert_expiry, auto_email, on_hold, notes, is_active, created_by)
          values (p_org, btrim(left(r ->> 'name', 120)), nullif(btrim(left(r ->> 'contact', 80)), ''), v_email,
                  nullif(btrim(left(r ->> 'phone', 40)), ''), nullif(btrim(left(r ->> 'address', 300)), ''),
                  nullif(btrim(left(r ->> 'ship_address', 300)), ''),
                  coalesce(nullif(r ->> 'terms', '')::int, (private.ws_settings(p_org)).default_terms),
                  v_tier, nullif(r ->> 'credit_limit_cents', '')::bigint, coalesce((r ->> 'tax_exempt')::boolean, false),
                  nullif(btrim(left(r ->> 'resale_cert', 60)), ''), nullif(r ->> 'cert_expiry', '')::date,
                  coalesce((r ->> 'auto_email')::boolean, false), coalesce((r ->> 'on_hold')::boolean, false),
                  nullif(btrim(left(r ->> 'notes', 1000)), ''), coalesce((r ->> 'is_active')::boolean, true), auth.uid());
          v_c_added := v_c_added + 1;
        end if;
      exception
        when sqlstate '22023' or sqlstate '22P02' or sqlstate '22003' or sqlstate '23514' then
          v_c_skipped := v_c_skipped + 1;
          if v_nprob < 200 then v_problems := v_problems || jsonb_build_object('sheet', 'Customers', 'line', v_line, 'kind', 'error', 'message', sqlerrm); v_nprob := v_nprob + 1; end if;
      end;
    end loop;
  end if;

  perform private.log_audit(p_org, 'user', 'catalog.workbook_applied', 'organization', p_org::text,
    jsonb_build_object('items_added', v_added, 'items_updated', v_updated, 'items_unchanged', v_unchanged, 'items_skipped', v_skipped,
                       'customers_added', v_c_added, 'customers_updated', v_c_updated, 'customers_unchanged', v_c_unchanged, 'customers_skipped', v_c_skipped));
  return jsonb_build_object(
    'items', jsonb_build_object('added', v_added, 'updated', v_updated, 'unchanged', v_unchanged, 'skipped', v_skipped),
    'customers', jsonb_build_object('added', v_c_added, 'updated', v_c_updated, 'unchanged', v_c_unchanged, 'skipped', v_c_skipped),
    'problems', v_problems);
end $$;
revoke all on function public.apply_catalog_workbook(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.apply_catalog_workbook(uuid, jsonb, jsonb) to authenticated;
