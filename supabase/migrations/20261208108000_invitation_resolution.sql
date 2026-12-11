-- ===========================================================================
-- TRAFFIX · Migration 9 of 9 — 20261208108000_invitation_resolution.sql
-- Automatic invitation resolution
-- ===========================================================================
-- When somebody is invited to a project before they have an account, the
-- invitation is stored against their e-mail address. This migration resolves
-- those invitations automatically the moment a matching profile appears, so a
-- student who signs up finds their project, role and group already in place
-- rather than having to be added a second time by the lecturer.
--
-- The trigger is `security definer` because the new user has no rights over
-- project_members yet — they are not a member until this runs.
-- ===========================================================================

create or replace function public.resolve_pending_invitations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invitation record;
  v_resolved integer := 0;
begin
  for v_invitation in
    select *
      from public.project_invitations
     where lower(email) = lower(new.email)
       and accepted_at is null
       and expires_at > now()
  loop
    -- Project membership. `on conflict do nothing` covers the case where the
    -- person was also added directly while the invitation was outstanding.
    insert into public.project_members (project_id, user_id, role, added_by)
    values (v_invitation.project_id, new.id, v_invitation.role, v_invitation.invited_by)
    on conflict (project_id, user_id) do nothing;

    -- Organisation membership, so the project is reachable through the
    -- organisation listing as well.
    insert into public.organisation_members (org_id, user_id, role, invited_by)
    values (v_invitation.org_id, new.id, 'org_member', v_invitation.invited_by)
    on conflict (org_id, user_id) do nothing;

    -- Group membership, where the invitation named a group.
    if v_invitation.group_id is not null then
      insert into public.group_members (group_id, user_id)
      values (v_invitation.group_id, new.id)
      on conflict (group_id, user_id) do nothing;
    end if;

    update public.project_invitations
       set accepted_at = now(),
           accepted_by = new.id
     where id = v_invitation.id;

    -- Audit entry, attributed to the inviter rather than the new user: it was
    -- their action that created the membership.
    insert into public.audit_logs
      (project_id, org_id, actor_id, action, entity_type, entity_id, summary, detail)
    values (
      v_invitation.project_id,
      v_invitation.org_id,
      v_invitation.invited_by,
      'invitation.accepted',
      'project_invitation',
      v_invitation.id,
      format('%s accepted an invitation and joined as %s', new.email, v_invitation.role),
      jsonb_build_object('email', new.email, 'role', v_invitation.role, 'groupId', v_invitation.group_id)
    );

    v_resolved := v_resolved + 1;
  end loop;

  return new;
end;
$$;

comment on function public.resolve_pending_invitations() is
  'Resolves any pending project invitations matching a new profile''s e-mail address, creating the project, organisation and group memberships the invitation specified.';

drop trigger if exists on_profile_created_resolve_invitations on public.profiles;
create trigger on_profile_created_resolve_invitations
  after insert on public.profiles
  for each row execute function public.resolve_pending_invitations();

-- ---------------------------------------------------------------------------
-- Retroactive resolution
-- Covers the case where a profile already existed when the invitation was
-- created — the trigger above only fires on insert. Called by the application
-- after sign-in as a safety net.
-- ---------------------------------------------------------------------------
create or replace function public.claim_my_invitations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_user  uuid := auth.uid();
  v_invitation record;
  v_count integer := 0;
begin
  if v_user is null then
    return 0;
  end if;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then
    return 0;
  end if;

  for v_invitation in
    select *
      from public.project_invitations
     where lower(email) = lower(v_email)
       and accepted_at is null
       and expires_at > now()
  loop
    insert into public.project_members (project_id, user_id, role, added_by)
    values (v_invitation.project_id, v_user, v_invitation.role, v_invitation.invited_by)
    on conflict (project_id, user_id) do nothing;

    insert into public.organisation_members (org_id, user_id, role, invited_by)
    values (v_invitation.org_id, v_user, 'org_member', v_invitation.invited_by)
    on conflict (org_id, user_id) do nothing;

    if v_invitation.group_id is not null then
      insert into public.group_members (group_id, user_id)
      values (v_invitation.group_id, v_user)
      on conflict (group_id, user_id) do nothing;
    end if;

    update public.project_invitations
       set accepted_at = now(), accepted_by = v_user
     where id = v_invitation.id;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

comment on function public.claim_my_invitations() is
  'Claims any outstanding invitations for the signed-in user. Safety net for invitations created after the account already existed.';

grant execute on function public.claim_my_invitations() to authenticated;

-- ---------------------------------------------------------------------------
-- Keep profile e-mail in step with auth.users
-- An address change should bring any invitation sent to the new address with
-- it, which the insert trigger alone would miss.
-- ---------------------------------------------------------------------------
create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = new.email, updated_at = now() where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.sync_profile_email();
