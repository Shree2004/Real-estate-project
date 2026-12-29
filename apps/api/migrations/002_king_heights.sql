-- The showcase project becomes King Heights, an imaginary place in Parel. Only words still as they
-- were first filled in are changed: whatever has been typed in Settings since stays. The homes,
-- people, enquiries and the project's id stay as they are.

create temporary table new_places (old text primary key, place jsonb not null) on commit drop;
insert into new_places (old, place) values
  ('Golf Course Extension Road', '{"name": "Banyan Avenue", "kind": "Road", "minutes": 3}'),
  ('Sector 55–56 Rapid Metro',   '{"name": "Old Loom Metro", "kind": "Metro", "minutes": 6}'),
  ('Cyber City',                 '{"name": "Harbour Quarter", "kind": "Offices", "minutes": 18}'),
  ('Artemis Hospital',           '{"name": "Blue Heron Hospital", "kind": "Hospital", "minutes": 11}'),
  ('Pathways School',            '{"name": "Paper Kite School", "kind": "School", "minutes": 12}'),
  ('Ambience Mall',              '{"name": "Lantern Arcade", "kind": "Shopping", "minutes": 20}'),
  ('IGI Airport T3',             '{"name": "Cloudport Airport", "kind": "Airport", "minutes": 35}');

update projects set
  slug           = case slug when 'aravali-crest' then 'king-heights' else slug end,
  name           = case name when 'Aravali Crest' then 'King Heights' else name end,
  tagline        = case tagline when 'Residences above the ridge' then 'Residences above the bay' else tagline end,
  city           = case city when 'Gurugram' then 'Parel' else city end,
  address        = case address when 'Sector 65, Golf Course Extension Road, Gurugram' then '1 Paper Lantern Lane, Parel' else address end,
  rera_no        = case rera_no when 'DEMO-RERA-0000 (placeholder)' then 'None (imaginary project)' else rera_no end,
  rera_authority = case rera_authority when 'Haryana Real Estate Regulatory Authority, Gurugram' then '' else rera_authority end,
  rera_url       = case rera_url when 'https://haryanarera.gov.in' then '' else rera_url end,
  nearby         = coalesce((
    select jsonb_agg(coalesce(p.place, n.was) order by n.at)
    from jsonb_array_elements(projects.nearby) with ordinality as n (was, at)
    left join new_places p on p.old = n.was ->> 'name'
  ), '[]'),
  updated_at     = now(),
  version        = version + 1
where id = 'proj-aravali-crest';
