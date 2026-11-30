-- #187: replacing or removing an item photo, or deleting an item, left the old object in the private
-- item-images bucket forever (no DELETE policy). Catalog managers may now delete their own business's
-- photos, but only ones no item points at any more, so a live photo can't be removed out from under an
-- item. The server actions remove the old object right after set_item_image / delete_item succeed.
create or replace function private.item_image_deletable(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  begin v_org := split_part(p_name, '/', 1)::uuid; exception when others then return false; end;
  return private.has_permission(v_org, 'wholesale.catalog.manage')
     and not exists (select 1 from public.items i where i.organization_id = v_org and i.image_path = p_name);
end $$;
revoke all on function private.item_image_deletable(text) from public, anon;
grant execute on function private.item_image_deletable(text) to authenticated;

create policy item_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'item-images' and private.item_image_deletable(name));
