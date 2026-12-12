-- Run this in the Supabase SQL editor.

create extension if not exists pgcrypto;

create table if not exists public.users (
    user_id uuid primary key default gen_random_uuid(),
    username text not null unique,
    user_password_hashed text not null,
    created_at timestamptz not null default now()
);

-- A user can have many chats. The list of chats for a user is the rows here.
create table if not exists public.chats (
    chat_id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(user_id) on delete cascade,
    title text,
    created_at timestamptz not null default now()
);

create index if not exists chats_user_id_idx on public.chats(user_id);

-- Convenience view: users with their chats as a list.
create or replace view public.users_with_chats as
select
    u.user_id,
    u.username,
    coalesce(array_agg(c.chat_id) filter (where c.chat_id is not null), '{}') as chats
from public.users u
left join public.chats c on c.user_id = u.user_id
group by u.user_id, u.username;

-- The Flask server uses the service_role key (which bypasses RLS).
-- Lock tables down so the anon/public key cannot read password hashes.
alter table public.users enable row level security;
alter table public.chats enable row level security;
