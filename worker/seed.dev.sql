-- DEV-ONLY seed for the local D1. Never apply to production.
--   wrangler d1 execute czerka --local --file worker/seed.dev.sql
-- Every person here is fictional. discord_id values are fake: the first three match
-- POST /api/auth/dev-login ("dev-<role>"), so dev sign-in lands on a filled-in dossier.
-- Op dates are relative to today: date('now','-6 days','weekday 1') = this week's Monday (UTC).

INSERT INTO members (id, discord_id, discord_username, display_name, role, rank, title, primary_division, divisions, activities, timezone, biography, mentor_member_id, joined_at) VALUES
  (1, 'dev-director', 'ilvara.moss.dev', 'Ilvara Moss', 'director', 'director', 'Director of Personnel', 'logistics', '["prospecting"]',
     '["Crafting","Mentoring"]', 'America/New_York', 'DEV SEED. Reads every application twice. Fictional.', NULL, '2025-11-02T19:00:00Z'),
  (2, 'dev-lead', 'tavek.dorn.dev', 'Tavek Dorn', 'lead', 'division_lead', 'Security Lead', 'security', '["acquisitions"]',
     '["Base busts","Duelling"]', 'America/Chicago', 'DEV SEED. Runs contract night. Fictional.', 1, '2026-01-15T01:30:00Z'),
  (3, 'dev-member', 'pell.arrano.dev', 'Pell Arrano', 'member', 'associate', NULL, 'prospecting', '[]',
     '["Surveying","Harvester upkeep"]', 'Europe/London', 'DEV SEED. Knows every high-stat spawn on Corellia. Fictional.', 1, '2026-06-01T18:00:00Z'),
  (4, 'seed-member-4', 'seri.vantos.dev', 'Seri Vantos', 'member', 'senior_associate', NULL, 'frontier_ops', '["logistics"]',
     '["Space combat","Component crafting"]', 'America/Los_Angeles', 'DEV SEED. Pilot first, crafter second. Fictional.', 2, '2026-03-20T04:00:00Z'),
  (5, 'seed-member-5', 'brix.holloway.dev', 'Brix Holloway', 'member', 'specialist', NULL, 'acquisitions', '["security"]',
     '["Heroics"]', NULL, NULL, 2, '2026-08-09T23:15:00Z');

-- Non-default privacy, so the "Hidden by member" paths have data.
INSERT INTO dossier_fields_privacy (member_id, field, visibility) VALUES
  (3, 'timezone', 'public'),
  (4, 'biography', 'hidden'),
  (4, 'op_signups', 'hidden'),
  (5, 'characters', 'members');

-- Member 3 has a second game (swtor) to show multi-game dossiers.
INSERT INTO characters (id, member_id, game, server, name, species, professions, faction, faction_status, home, biography, is_primary) VALUES
  (1, 1, 'swg', 'restoration', 'Ilvara Moss', 'Human',
     '[{"name":"Architect","tier":"master","note":null},{"name":"Merchant","tier":"journeyman","note":null}]', 'neutral', NULL, 'Coronet, Corellia', NULL, 1),
  (2, 1, 'swg', 'restoration', 'Quill Nareth', 'Bothan', '[{"name":"Chef","tier":"novice","note":"alt for buffs"}]', 'neutral', NULL, NULL, NULL, 0),
  (3, 2, 'swg', 'restoration', 'Tavek Dorn', 'Zabrak', '[{"name":"Commando","tier":"master","note":null}]', 'imperial', 'covert', 'Bestine, Tatooine', NULL, 1),
  (4, 3, 'swg', 'restoration', 'Pell Arrano', 'Sullustan', '[{"name":"Surveyor","tier":"elite","note":"chemicals and ore"}]', 'neutral', NULL, 'Tyrena, Corellia', NULL, 1),
  (5, 3, 'swg', 'restoration', 'Dask Ombru', 'Rodian', '[{"name":"Scout","tier":"journeyman","note":null}]', 'rebel', 'on_leave', NULL, NULL, 0),
  (6, 3, 'swtor', 'star-forge', 'Pell Arrano', 'Human', '[{"name":"Smuggler","tier":null,"note":null}]', 'neutral', NULL, NULL, 'Same pilot, different galaxy.', 0),
  (7, 4, 'swg', 'restoration', 'Seri Vantos', 'Twi''lek', '[{"name":"Pilot","tier":"master","note":null},{"name":"Shipwright","tier":"journeyman","note":null}]', 'rebel', 'declared', 'Coronet, Corellia', NULL, 1),
  (8, 5, 'swg', 'restoration', 'Brix Holloway', 'Trandoshan', '[{"name":"Bounty Hunter","tier":"master","note":null}]', 'neutral', NULL, NULL, NULL, 1),
  (9, 5, 'swg', 'restoration', 'Lomi Vex', 'Human', '[{"name":"Doctor","tier":"master","note":null}]', 'neutral', NULL, NULL, NULL, 0);

-- Sign-ups for this week and next week's roster.
INSERT INTO op_signups (op_id, week_start, member_id, character_id, status, note) VALUES
  (1, date('now','-6 days','weekday 1'), 3, 4, 'going', NULL),
  (2, date('now','-6 days','weekday 1'), 5, 8, 'going', NULL),
  (2, date('now','-6 days','weekday 1'), 1, 2, 'tentative', 'buffs only'),
  (3, date('now','-6 days','weekday 1'), 2, 3, 'going', NULL),
  (5, date('now','-6 days','weekday 1'), 4, 7, 'going', NULL),
  (2, date('now','+1 days','weekday 1'), 5, 9, 'going', 'healer'),
  (3, date('now','+1 days','weekday 1'), 2, 3, 'going', NULL),
  (3, date('now','+1 days','weekday 1'), 4, 7, 'tentative', NULL),
  (4, date('now','+1 days','weekday 1'), 1, 1, 'going', 'crafter on call');

INSERT INTO notices (audience, title, body, author_member_id, author_label, published_at, expires_at) VALUES
  ('public', 'DEV: Recruiting is open', 'Fictional dev notice. Form CZ-114 is accepting applications.', 1, 'Director of Personnel',
     strftime('%Y-%m-%dT%H:%M:%SZ','now','-3 days'), NULL),
  ('members', 'DEV: Discord roles re-sync', 'Fictional dev notice. Sign out and back in if your role looks wrong.', 1, 'Board',
     strftime('%Y-%m-%dT%H:%M:%SZ','now','-2 days'), NULL),
  ('employees', 'DEV: Material budget for next month is open', 'Fictional dev notice. Submit reimbursement requests to Logistics.', 1, 'Director of Personnel',
     strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 days'), NULL),
  ('employees', 'DEV: Expired notice', 'Fictional dev notice. Should not appear in GET /api/notices.', 2, 'Security Lead',
     strftime('%Y-%m-%dT%H:%M:%SZ','now','-20 days'), strftime('%Y-%m-%dT%H:%M:%SZ','now','-10 days'));

INSERT INTO service_records (member_id, kind, title, detail, op_id, occurred_on, logged_by, logged_by_label) VALUES
  (3, 'op_attended', 'Harvester maintenance', NULL, 1, date('now','-13 days'), 1, 'Director of Personnel'),
  (3, 'commendation', 'Prospecting commendation', 'Flagged three high-stat spawns in one week', NULL, date('now','-9 days'), 1, 'Director of Personnel'),
  (4, 'op_attended', 'Space patrol', NULL, 5, date('now','-7 days'), 2, 'Security Lead'),
  (4, 'promotion', 'Promoted to Senior Associate', NULL, NULL, '2026-07-01', 1, 'Director of Personnel'),
  (5, 'op_attended', 'Heroic run', NULL, 2, date('now','-11 days'), 2, 'Security Lead'),
  (5, 'milestone', 'First month with the corporation', NULL, NULL, '2026-09-09', 1, 'Director of Personnel'),
  (2, 'mentor', 'Mentored two new hires', NULL, NULL, '2026-04-01', 1, 'Director of Personnel');

INSERT INTO member_orders (requester_member_id, item, quantity, notes, materials_supplied, due_on, status, claimed_by, claimed_at) VALUES
  (5, 'Composite armour set', 3, NULL, 1, NULL, 'open', NULL, NULL),
  (4, 'Starfighter engine, Mk IV', 1, 'Any stats over 90% decay resist', 0, date('now','+7 days'), 'claimed', 1, strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 days')),
  (3, 'Stim pack C', 50, NULL, 0, NULL, 'done', 1, strftime('%Y-%m-%dT%H:%M:%SZ','now','-5 days'));

-- One pending application (anonymous, no discord_id), shown in the board queue.
INSERT INTO applications (status, applicant_name, discord_handle, character_name, species, professions, faction, primary_division, other_divisions, availability, experience, timezone, about, ip_hash) VALUES
  ('new', 'Kael Ostrin', 'kael.ostrin.dev', 'Kael Ostrin', 'Mon Calamari', '[{"name":"Weaponsmith","tier":null,"note":null}]', 'neutral',
   'logistics', '["prospecting"]', '["weekend_evenings"]', 'returning_veteran', 'America/Denver', 'DEV SEED. Fictional applicant.', 'dev-seed-ip-hash');

INSERT INTO audit_log (actor_member_id, actor_label, action, target_type, target_id, detail) VALUES
  (1, 'Ilvara Moss', 'notice.create', 'notice', '1', '{"audience":"public"}');
