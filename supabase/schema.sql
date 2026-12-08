-- Pega esto en Supabase > SQL Editor > Run

create table if not exists public.designs (
  id          uuid primary key,
  name        text not null,
  front_path  text not null,
  back_path   text not null,
  share_token text not null unique,
  created_at  timestamptz not null default now()
);

-- RLS activado y SIN políticas: nadie con la llave pública (anon) puede leer ni escribir.
-- Solo tu servidor (llave service_role) accede a los datos.
alter table public.designs enable row level security;

-- Bucket PRIVADO para las imágenes (máx. 15 MB, solo PNG/JPG/WebP)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cards', 'cards', false, 15728640, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- Permisos para la llave service_role (Supabase ya no los da solos en tablas nuevas)
grant usage on schema public to service_role;
grant select, insert, update, delete on public.designs to service_role;
