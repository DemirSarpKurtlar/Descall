-- Yardım Merkezi (support.descall.com). Additive only: four new tables, nothing else changes.
--   help_articles               one row per help article (slug, category, draft / published, counters)
--   help_article_translations   the text per language; source_rev < help_articles.source_rev = stale
--                               (the Turkish source changed after this language was written)
--   help_article_votes          "Was this helpful?" one row per article per voter (keyed hash, never an id or IP)
--   help_status_incidents       incidents the team writes for the status page (per-language title / body)
-- Support requests are NOT here: they are user_feedback rows with details.source = 'support'
-- (guests: user_id = 'guest:<keyed hash of the address>', the address in details.guestEmail).
-- Written and read by the backend (service role) only: RLS on, no policies, no anon /
-- authenticated grants. Before this file is applied the API serves the seed articles read-only
-- (ready:false) and every write answers 503 not_ready.
-- Seed content: 20261207b_help_center_seed.sql (generated, insert ... on conflict do nothing).
-- Reverse: drop table public.help_status_incidents, public.help_article_votes,
--          public.help_article_translations, public.help_articles;

create table if not exists public.help_articles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 80),
  category text not null check (category in ('account', 'calls', 'servers', 'plus', 'descoin', 'privacy', 'apps')),
  status text not null default 'draft' check (status in ('draft', 'published')),
  sort integer not null default 100 check (sort between 0 and 999),
  related text[] not null default '{}',
  source_rev integer not null default 1 check (source_rev >= 1),
  views bigint not null default 0 check (views >= 0),
  helpful_yes integer not null default 0 check (helpful_yes >= 0),
  helpful_no integer not null default 0 check (helpful_no >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete set null
);

create table if not exists public.help_article_translations (
  article_id uuid not null references public.help_articles (id) on delete cascade,
  locale text not null check (locale in ('tr', 'en', 'de', 'es', 'fr', 'pt-BR', 'ru')),
  title text not null check (char_length(title) between 3 and 140),
  summary text not null default '' check (char_length(summary) <= 300),
  body text not null check (char_length(body) between 1 and 20000),
  keywords text[] not null default '{}',
  source_rev integer not null default 1 check (source_rev >= 1),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete set null,
  primary key (article_id, locale)
);

create table if not exists public.help_article_votes (
  article_id uuid not null references public.help_articles (id) on delete cascade,
  voter text not null check (voter ~ '^[0-9a-f]{40}$'),
  helpful boolean not null,
  created_at timestamptz not null default now(),
  primary key (article_id, voter)
);

create table if not exists public.help_status_incidents (
  id uuid primary key default gen_random_uuid(),
  title jsonb not null default '{}'::jsonb,
  body jsonb not null default '{}'::jsonb,
  level text not null check (level in ('minor', 'major', 'maint')),
  services text[] not null default '{}',
  started_at timestamptz not null,
  resolved_at timestamptz,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint help_status_incidents_order check (resolved_at is null or resolved_at >= started_at)
);

create index if not exists help_articles_status_category_idx on public.help_articles (status, category, sort);
create index if not exists help_article_translations_locale_idx on public.help_article_translations (locale);
create index if not exists help_status_incidents_started_idx on public.help_status_incidents (started_at desc);

alter table public.help_articles enable row level security;
alter table public.help_article_translations enable row level security;
alter table public.help_article_votes enable row level security;
alter table public.help_status_incidents enable row level security;
revoke all on table public.help_articles from anon, authenticated;
revoke all on table public.help_article_translations from anon, authenticated;
revoke all on table public.help_article_votes from anon, authenticated;
revoke all on table public.help_status_incidents from anon, authenticated;
grant all on table public.help_articles to service_role;
grant all on table public.help_article_translations to service_role;
grant all on table public.help_article_votes to service_role;
grant all on table public.help_status_incidents to service_role;

-- Help center requests are listed by owner (guests included) from routes/support.js.
create index if not exists user_feedback_user_updated_idx on public.user_feedback (user_id, updated_at desc);
