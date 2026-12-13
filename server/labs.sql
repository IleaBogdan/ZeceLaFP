begin;

create table if not exists public.labs (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null check (char_length(title) between 1 and 120),
    code text not null default '' check (char_length(code) <= 20000),
    homework jsonb,
    homework_path text,
    revision integer not null default 0 check (revision >= 0),
    review jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.lab_runs (
    id uuid primary key default gen_random_uuid(),
    lab_id uuid not null references public.labs(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    revision integer not null,
    code text not null,
    homework jsonb not null,
    homework_path text not null,
    turns jsonb not null default '[]'::jsonb,
    version integer not null default 0,
    completed_at timestamptz,
    created_at timestamptz not null default now(),
    unique (lab_id, revision)
);

create table if not exists public.lab_review_events (
    id uuid primary key default gen_random_uuid(),
    lab_id uuid not null references public.labs(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    revision integer not null check (revision >= 0),
    homework_path text not null,
    code text not null check (char_length(code) <= 20000),
    status text not null check (status in ('good', 'hint', 'error')),
    category text not null check (category in ('syntax', 'logic', 'types', 'runtime', 'edge_cases', 'requirements', 'other', 'none')),
    message text not null,
    hint text not null default '',
    lines jsonb not null default '[]'::jsonb,
    complete boolean not null default false,
    created_at timestamptz not null default now(),
    unique (lab_id, revision)
);

create index if not exists lab_review_events_owner_revision_idx
    on public.lab_review_events(user_id, lab_id, revision);
alter table public.lab_review_events enable row level security;
revoke all on public.lab_review_events from anon, authenticated;
grant select, insert, update, delete on public.lab_review_events to service_role;

create index if not exists labs_user_updated_idx on public.labs(user_id, updated_at desc);
create index if not exists lab_runs_user_lab_idx on public.lab_runs(user_id, lab_id, created_at desc);

alter table public.labs enable row level security;
alter table public.lab_runs enable row level security;
revoke all on public.labs, public.lab_runs from anon, authenticated;
grant select, insert, update, delete on public.labs, public.lab_runs to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('zecelafp-homework', 'zecelafp-homework', false, 20971520,
        array['text/plain', 'text/markdown', 'application/pdf'])
on conflict (id) do nothing;

create table if not exists public.practice_tests (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null,
    focus text not null,
    sources jsonb not null,
    questions jsonb not null check (jsonb_array_length(questions) = 3),
    problem jsonb not null,
    answers jsonb not null default '[]'::jsonb check (jsonb_array_length(answers) <= 3),
    version integer not null default 0,
    lab_id uuid references public.labs(id) on delete set null,
    created_at timestamptz not null default now()
);
create index if not exists practice_tests_owner_created_idx on public.practice_tests(user_id, created_at desc);
alter table public.practice_tests enable row level security;
revoke all on public.practice_tests from anon, authenticated;
grant select, insert, update, delete on public.practice_tests to service_role;

commit;
