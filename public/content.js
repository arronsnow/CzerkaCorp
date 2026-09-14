/* ------------------------------------------------------------------
   CZERKA_DEFAULTS — every word on the site.

   These are the fallbacks. Anything saved through the admin panel is
   stored in Cloudflare KV and layered on top of this at page load, so
   this file is your safety net: if KV is empty, wiped, or unreachable,
   the site still renders exactly as written here.

   You can edit this file directly too. Committing a change here moves
   the baseline; the admin panel moves the live override.
   ------------------------------------------------------------------ */
window.CZERKA_DEFAULTS = {

  site: {
    server: "SWG Restoration",
    faction: "Neutral",
    hq: "Corellia",
    personnel: "64 active",
    personnelNote: "figure disputed",
    recruiting: "Open",
    timezone: "US Eastern",
    tagline: "Arms · Research · Acquisition"
  },

  links: {
    forum:   "https://czerkacorpswg.freeforums.net/",
    discord: "https://discord.gg/4VAQMdwrgE",
    server:  "https://swgr.org/home/"
  },

  discord: { inviteCode: "4VAQMdwrgE" },

  theme: { videoId: "yBfm_v7P3rA", volume: 30 },

  hero: {
    eyebrow: "Player association · Star Wars Galaxies",
    line1: "Both sides",
    line2: "pay in credits",
    lede: "The Empire has a fleet. The Alliance has a cause. Czerka has the invoice. We run harvesters, heroics, and hangars across the galaxy without wearing anybody's uniform but our own. Bring a skill — we'll find a contract for it.",
    ctaApply: "File an application",
    ctaForum: "Visit the forum",
    ctaDiscord: "Join the Discord"
  },

  ticker: [
    "CZERKA CORPORATION",
    "ARMS, RESEARCH, ACQUISITION",
    "ALL CONTRACTS HONORED",
    "TERMS ARE FINAL",
    "NO REFUNDS",
    "HIRING ON CORELLIA"
  ],

  neutral: {
    heading: "We don't pick sides.",
    body: "Czerka is a neutral association, and that's a deliberate business decision rather than cowardice. Imperials and Rebels both wear our armour, fly our components, and buy our spice. Declare for whoever you like — nobody here will ask you to change it, and nobody will flag you into a war you didn't sign up for. Faction is your character's problem. Credits are ours."
  },

  charter: {
    eyebrow: "Document CZ-001 · Corporate charter",
    heading: "We are Czerka.",
    p1: "We run on terms, not on guilt. You know what you're owed, you know what's expected, and nobody sends you a passive-aggressive tell for missing a Tuesday. Everything below is the arrangement, written down, so there's nothing to relitigate later.",
    p2: "What you get: a stocked guild hall, crafters who take your orders seriously, groups that actually form, and people who log in. What we get: someone else who logs in. It balances.",
    clauses: [
      { title: "Nobody drills anybody", body: "No mandatory attendance, no activity quotas, no performance reviews. Show up when you can. Say so when you can't." },
      { title: "The vault is stocked", body: "Buffs, stims, and starter gear are free to members. Crafters are reimbursed for materials, not thanked and forgotten." },
      { title: "Loot has rules", body: "Posted before the run, not argued after it. Rare schematics go to the crafter who'll actually use them." },
      { title: "New hires get a mentor", body: "Every applicant is assigned to a division lead for their first two weeks. Questions are cheaper than mistakes." },
      { title: "Drama is a terminable offence", body: "The one rule we enforce without discussion. This is a game from 2003. Act like it's supposed to be fun." }
    ]
  },

  divisions: {
    eyebrow: "Organisational structure",
    heading: "Five divisions. Pick your payroll.",
    lede: "Nobody's locked in. Most members draw from two or three — but every applicant gets a primary, so somebody is responsible for getting you geared and grouped.",
    items: [
      { code: "DIV-01 · Acquisitions", name: "Acquisitions", desc: "Heroics, instances, and anything with a boss at the end of it.",
        bullets: ["Weekly heroic rotation", "Loot council, rules posted first", "Gear-up runs for new hires"] },
      { code: "DIV-02 · Security", name: "Security", desc: "Contract work for whichever side is paying. Base busts, escorts, open-world scraps.",
        bullets: ["Faction-agnostic — declare as you like", "Duelling nights and build coaching", "Stims and armour supplied"] },
      { code: "DIV-03 · Logistics", name: "Logistics", desc: "Crafters, factories, and the vendor network that pays for everything else.",
        bullets: ["Member orders at cost", "Shared schematic library", "Vendor row at the guild hall"] },
      { code: "DIV-04 · Prospecting", name: "Prospecting", desc: "Surveying and harvester management. Unglamorous. Load-bearing.",
        bullets: ["Shared harvester grid", "Alerts on high-stat spawns", "Open access to the stockpile"] },
      { code: "DIV-05 · Frontier Ops", name: "Frontier Ops", desc: "Space. Convoy escorts, dogfights, and components worth the trip out.",
        bullets: ["Pilot training, any faction", "Component crafting pipeline", "Group missions, not solo grind"] }
    ]
  },

  ops: {
    eyebrow: "Schedule B · Weekly operations",
    heading: "The roster",
    note: "Times posted in US Eastern. Nothing here is mandatory. Everything here runs whether you show or not.",
    items: [
      { day: "Monday",    op: "Harvester maintenance", div: "Prospecting",  note: "Drop by, top up power, take what you need.", hot: false },
      { day: "Wednesday", op: "Heroic run",            div: "Acquisitions", note: "Rotating instance. New hires welcome — we'll carry you.", hot: true },
      { day: "Friday",    op: "Contract night",        div: "Security",     note: "Base busts and open-world work. Armour supplied.", hot: true },
      { day: "Saturday",  op: "Crafting clinic",       div: "Logistics",    note: "Bring orders, bring resources, or bring nothing.", hot: false },
      { day: "Sunday",    op: "Space patrol",          div: "Frontier Ops", note: "Pilot training in the first hour.", hot: false }
    ]
  },

  board: {
    eyebrow: "Executive personnel",
    heading: "Board of directors",
    lede: "Whoever signs off on your application. Message any of them in-game or on the forum — you don't need to go through channels.",
    items: [
      { role: "Chief Executive",          who: "", desc: "Guild leader. Final say on charters, contracts, and who gets the good vendor slot." },
      { role: "Director of Security",     who: "", desc: "Runs contract nights and anything involving being shot at." },
      { role: "Director of Acquisitions", who: "", desc: "Schedules heroics and keeps the loot rules honest." },
      { role: "Director of Logistics",    who: "", desc: "Master crafter. Owns the vendor network and the material budget." },
      { role: "Director of Personnel",    who: "", desc: "Reads every application. Assigns your mentor. Ask them anything." }
    ]
  },

  enlist: {
    eyebrow: "Form CZ-114",
    heading: "Personnel acquisition",
    lede: "Fill this in, hit Generate, and paste the result into a new thread on our forum. You'll hear back within a day or two — usually faster.",
    notes: [
      { title: "Requirements", body: "None. No minimum level, no gear check, no interview. If you can be civil in guild chat you've cleared the bar." },
      { title: "Faction", body: "Imperial, Rebel, or neutral — all fine. We don't audit your allegiance and we won't ask you to switch." },
      { title: "Faster route", body: "Whisper any director in-game and skip the paperwork. The form just means we won't forget you." }
    ]
  },

  footer: {
    fineprint: "A player association in Star Wars Galaxies. Unaffiliated with Disney or Lucasfilm; all marks belong to their owners. Aurebesh by Pixel Sagas, freeware licence. No liability accepted for gear lost during scheduled operations."
  }
};
