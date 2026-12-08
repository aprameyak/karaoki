alter table public.songs
  add column source_url text check (source_url is null or char_length(source_url) <= 500),
  add column source_license text check (source_license is null or char_length(source_license) <= 40),
  add column source_creator text check (source_creator is null or char_length(source_creator) <= 200);
