create unique index songs_user_source_idx on public.songs (user_id, source_url)
  where source_url is not null;
