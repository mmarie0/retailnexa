-- Wholesale items: a barcode/UPC photo stored beside the product photo in the
-- private item-images bucket ({org}/{item}/{uuid}.jpg|png|webp). The path is
-- set only through set_item_barcode_image. Active barcode photos cannot be
-- deleted from storage, and deleting an item frees both photos for cleanup.

alter table public.items
  add column barcode_image_path text
  check (
    barcode_image_path is null
    or (
      char_length(barcode_image_path) <= 200
      and barcode_image_path ~ ('^' || organization_id::text || '/' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
    )
  );

comment on column public.items.barcode_image_path is
  'Barcode photo in the private item-images bucket ({org}/{item}/{file}); set via set_item_barcode_image.';

-- items uses column grants so cost stays hidden. New columns are granted by name.
grant select (barcode_image_path) on public.items to authenticated;

create index items_barcode_image_path_idx
  on public.items (organization_id, barcode_image_path)
  where barcode_image_path is not null;

-- Point an item at its uploaded barcode photo (the object must exist under that
-- item), or clear the photo with a null path. p_upc, when given, stores the
-- confirmed barcode digits on the item. A null p_upc leaves the current UPC.
create or replace function public.set_item_barcode_image(p_org uuid, p_item uuid, p_path text, p_upc text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_digits text;
begin
  perform private.ws_guard(p_org, 'wholesale.catalog.manage');
  if not exists (select 1 from public.items i where i.id = p_item and i.organization_id = p_org) then
    raise exception 'that item was not found' using errcode = '22023';
  end if;
  if p_path is not null then
    if p_path !~ ('^' || p_org::text || '/' || p_item::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'item-images' and o.name = p_path) then
      raise exception 'upload the photo first' using errcode = '22023';
    end if;
  end if;
  if p_upc is not null then
    v_digits := regexp_replace(p_upc, '[^0-9]', '', 'g');
    if char_length(v_digits) < 6 or char_length(v_digits) > 14 or private.upc_key(v_digits) is null then
      raise exception 'the UPC needs digits' using errcode = '22023';
    end if;
  end if;
  update public.items
     set barcode_image_path = p_path,
         upc = case when p_upc is null then upc else v_digits end
   where id = p_item and organization_id = p_org;
end $$;
revoke all on function public.set_item_barcode_image(uuid, uuid, text, text) from public, anon;
grant execute on function public.set_item_barcode_image(uuid, uuid, text, text) to authenticated;

-- A photo still used as the product photo or the barcode photo cannot be deleted.
create or replace function private.item_image_deletable(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  begin v_org := split_part(p_name, '/', 1)::uuid; exception when others then return false; end;
  return private.has_permission(v_org, 'wholesale.catalog.manage')
     and not exists (
       select 1 from public.items i
        where i.organization_id = v_org
          and (i.image_path = p_name or i.barcode_image_path = p_name)
     );
end $$;
revoke all on function private.item_image_deletable(text) from public, anon;
grant execute on function private.item_image_deletable(text) to authenticated;
