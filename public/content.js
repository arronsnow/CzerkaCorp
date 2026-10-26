/* ------------------------------------------------------------------
   CZERKA_DEFAULTS — every word on the site.

   This file IS the site's copy. Every page renders from it and holds
   no text of its own, so changing a string here changes the page.

   Edit it on github.com (open the file, click the pencil, commit) and
   GitHub Actions republishes in about a minute. No build step.

   Honesty rule: nothing here is a live number. Anything that looks like
   a figure (personnel, times) is typed by a human and is labelled on the
   page as "Managed · content.js". Live data comes only from Discord's
   invite API or the Czerka Network API.
   ------------------------------------------------------------------ */
window.CZERKA_DEFAULTS = {

  site: {
    server: "SWG Restoration",
    faction: "Neutral",
    hq: "Corellia",
    personnel: "64 active",
    personnelNote: "Board estimate · not a live count",
    recruiting: "Open",
    recruitingNote: "All divisions",
    timezone: "US Eastern",
    tagline: "Arms · Research · Acquisition",
    shortName: "Czerka Corp",
    // Date the board last edited this file. Shown as "Updated …" on the homepage.
    lastUpdated: "2026-10-22",
    editedBy: "the board"
  },

  links: {
    forum:   "https://czerkacorpswg.freeforums.net/",
    discord: "https://discord.gg/4VAQMdwrgE",
    server:  "https://swgr.org/home/"
  },

  discord: { inviteCode: "4VAQMdwrgE" },

  theme: { videoId: "yBfm_v7P3rA", volume: 30 },

  /* Site shell: header, mobile menu, footer. href is relative to the site
     root; the shell fixes it up for pages in sub-folders (network/). */
  nav: {
    skip: "Skip to content",
    menu: "Menu",
    close: "Close menu",
    home: "Home",
    items: [
      { label: "Charter",    href: "index.html#charter" },
      { label: "Divisions",  href: "index.html#divisions" },
      { label: "Operations", href: "operations.html" },
      { label: "Personnel",  href: "personnel.html" },
      { label: "Board",      href: "index.html#board" },
      { label: "Forum",      link: "forum", external: true },
      { label: "Enlist",     href: "enlist.html" }
    ],
    extra: [
      { label: "Discord",    link: "discord", external: true }
    ],
    network: "Access network",
    networkLong: "Access corporate network",
    join: "Join the corporation",
    signedIn: "Network"
  },

  aurebesh: {
    label: "Aurebesh",
    title: "Aurebesh immersion",
    explain: "Adds Aurebesh labels. English stays primary.",
    on: "Aurebesh immersion on. Labels gain Aurebesh subtitles; English stays primary.",
    off: "Aurebesh immersion off."
  },

  music: { play: "Play theme music", pause: "Pause theme music", label: "Theme", unavailable: "Track unavailable" },

  hero: {
    eyebrow: "Player association · Star Wars Galaxies Restoration",
    eyebrowShort: "Star Wars Galaxies · Restoration",
    transmission: "Corporate transmission · Open channel",
    title1: "Czerka",
    title2: "Corporation",
    motto1: "We don't pick sides.",
    motto2: "We take contracts.",
    line1: "Both sides",
    line2: "pay in credits",
    lede: "The Empire has a fleet. The Alliance has a cause. Czerka has the invoice. We run harvesters, heroics, and hangars across the galaxy without wearing anybody's uniform but our own. Bring a skill — we'll find a contract for it.",
    ledeShort: "The Empire has a fleet. The Alliance has a cause. Czerka has the invoice. Bring a skill and we'll find a contract for it.",
    ctaApply: "File an application",
    ctaForum: "Visit the forum",
    ctaDiscord: "Join the Discord",
    ctaJoin: "Join the corporation",
    ctaOps: "Explore operations",
    ctaNetwork: "Access corporate network",
    scroll: "Scroll · Corporate overview",
    artAlt: "Original illustration: Czerka's orbital foundry above the limb of Corellia, freighters inbound on the cargo lane.",
    callouts: [
      { id: "foundry", title: "Coronet orbital foundry", sub: "Corellia · Grid K-7 · Czerka holding" },
      { id: "lane",    title: "Freight lane 04",         sub: "Inbound · Contract cargo" }
    ]
  },

  /* Corporate status panel. Every row names its source on the page. */
  status: {
    title: "Corporate status",
    managed: "Managed · content.js",
    live: "Live · Discord invite API",
    liveTag: "Live",
    checking: "Checking…",
    unavailable: "Unavailable",
    labels: {
      server: "Server", allegiance: "Allegiance", hq: "Headquarters",
      personnel: "Personnel", hiring: "Hiring", discord: "Discord", nextOp: "Next op"
    },
    discordValue: "{online} online · {members} members",
    noOps: "None scheduled"
  },

  ticker: [
    "CZERKA CORPORATION",
    "ARMS, RESEARCH, ACQUISITION",
    "ALL CONTRACTS HONORED",
    "TERMS ARE FINAL",
    "NO REFUNDS",
    "HIRING ON CORELLIA"
  ],
  tickerTag: "HoloNet",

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

  /* id matches the API's division slug; art is the insignia file. */
  divisions: {
    eyebrow: "Organisational structure",
    heading: "Five divisions. Pick your payroll.",
    heading1: "Five divisions.",
    heading2: "Pick your payroll.",
    lede: "Nobody's locked in. Most members draw from two or three — but every applicant gets a primary, so somebody is responsible for getting you geared and grouped.",
    lead: "Lead",
    leadVacant: "Lead · vacant",
    file: "Division file",
    items: [
      { id: "acquisitions", art: "assets/art/insignia-acquisitions.svg",
        code: "DIV-01 · Acquisitions", name: "Acquisitions", desc: "Heroics, instances, and anything with a boss at the end of it.",
        short: "Heroics and instances",
        bullets: ["Weekly heroic rotation", "Loot council, rules posted first", "Gear-up runs for new hires"] },
      { id: "security", art: "assets/art/insignia-security.svg",
        code: "DIV-02 · Security", name: "Security", desc: "Contract work for whichever side is paying. Base busts, escorts, open-world scraps.",
        short: "Contract work, base busts, escorts",
        bullets: ["Faction-agnostic — declare as you like", "Duelling nights and build coaching", "Stims and armour supplied"] },
      { id: "logistics", art: "assets/art/insignia-logistics.svg",
        code: "DIV-03 · Logistics", name: "Logistics", desc: "Crafters, factories, and the vendor network that pays for everything else.",
        short: "Crafters and vendors",
        bullets: ["Member orders at cost", "Shared schematic library", "Vendor row at the guild hall"] },
      { id: "prospecting", art: "assets/art/insignia-prospecting.svg",
        code: "DIV-04 · Prospecting", name: "Prospecting", desc: "Surveying and harvester management. Unglamorous. Load-bearing.",
        short: "Surveying and harvesters",
        bullets: ["Shared harvester grid", "Alerts on high-stat spawns", "Open access to the stockpile"] },
      { id: "frontier_ops", art: "assets/art/insignia-frontier-ops.svg",
        code: "DIV-05 · Frontier Ops", name: "Frontier Ops", desc: "Space. Convoy escorts, dogfights, and components worth the trip out.",
        short: "Space and components",
        bullets: ["Pilot training, any faction", "Component crafting pipeline", "Group missions, not solo grind"] }
    ]
  },

  /* time is "HH:MM" in US Eastern, typed by the board ("" = not fixed). */
  ops: {
    eyebrow: "Schedule B · Weekly operations",
    heading: "The roster",
    note: "Times posted in US Eastern. Nothing here is mandatory. Everything here runs whether you show or not.",
    tz: "ET",
    tzLong: "US Eastern",
    showMyTime: "Show my time",
    showEastern: "Show US Eastern",
    timeTbc: "Time TBC",
    featured: "Featured",
    open: "Open",
    fullRoster: "Full roster and sign-ups",
    columns: { day: "Day", op: "Operation", div: "Division", notes: "Notes" },
    items: [
      { id: "harvester-maintenance", day: "Monday",    time: "",      op: "Harvester maintenance", div: "Prospecting",  brief: "drop by, top up power", note: "Drop by, top up power, take what you need.", hot: false },
      { id: "heroic-run",            day: "Wednesday", time: "20:00", op: "Heroic run",            div: "Acquisitions", brief: "new hires carried",     note: "Rotating instance. New hires welcome — we'll carry you.", hot: true },
      { id: "contract-night",        day: "Friday",    time: "21:00", op: "Contract night",        div: "Security",     brief: "armour supplied",       note: "Base busts and open-world work. Armour supplied.", hot: true },
      { id: "crafting-clinic",       day: "Saturday",  time: "15:00", op: "Crafting clinic",       div: "Logistics",    brief: "bring orders or nothing", note: "Bring orders, bring resources, or bring nothing.", hot: false },
      { id: "space-patrol",          day: "Sunday",    time: "",      op: "Space patrol",          div: "Frontier Ops", brief: "pilot training first",  note: "Pilot training in the first hour.", hot: false }
    ]
  },

  /* Homepage "This week" column. */
  intel: {
    eyebrow: "Corporate intelligence",
    heading: "This week",
    schedule: "Schedule B · Operations",
    source: "Source · content.js, edited by the board",
    updated: "Updated",
    forumOffline: {
      title: "Forum activity feed is offline",
      body: "ProBoards has no public feed we can read. Latest threads are on the forum itself.",
      cta: "Open forum"
    }
  },

  /* audience: "public" shows on the public site; "employees" only in the Network. */
  notices: {
    heading: "Corporate notices",
    postedBy: "Posted by the board",
    empty: "No notices posted.",
    items: [
      { id: "CZ-N-031", date: "2026-10-22", audience: "public",
        title: "Vendor row relocated to the Coronet guild hall, east wing",
        body: "Same crafters, same prices. Waypoint pinned in Discord #logistics." },
      { id: "CZ-N-030", date: "2026-10-17", audience: "public",
        title: "Heroic rotation: Axkva Min returns this Wednesday",
        body: "Loot rules posted on the forum thread before the run, as always." }
    ]
  },

  board: {
    eyebrow: "Executive personnel",
    heading: "Board of directors",
    lede: "Whoever signs off on your application. Message any of them in-game or on the forum — you don't need to go through channels.",
    vacant: "Vacant",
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
    ],

    /* Homepage teaser for the full four-step form on enlist.html */
    promoTitle: "Apply on the new Form CZ-114",
    promoBody: "Four short steps, saved on this device as you go, sent straight to the Director of Personnel.",
    promoCta: "Open Form CZ-114",
    generatorNote: "Prefer the forum? The quick generator below still works.",

    /* enlist.html — four-step application */
    page: {
      eyebrow: "Form CZ-114 · Personnel acquisition",
      heading: "File an application",
      lede: "Four short steps. A director reads every one and you'll hear back within a day or two, usually faster.",
      formTitle: "Application",
      formMeta: "CZ-114 · Rev. D",
      draftSaved: "Draft saved on this device",
      draftCleared: "Draft cleared",
      back: "Back",
      next: "Continue",
      toReview: "Continue to review",
      submit: "Send application",
      sending: "Sending…",
      forumFallback: "Prefer the forum?",
      forumFallbackCta: "Generate text to paste instead",
      required: "Required",
      optional: "optional",
      steps: [
        { id: "identity",  label: "Identity",
          heading: "Who's applying?",
          lede: "Your Discord handle lets the board find you. Nothing here is shared outside Czerka." },
        { id: "character", label: "Character",
          heading: "Your main character",
          lede: "The one you'll play most. You can add alts to your dossier after you join." },
        { id: "divisions", label: "Divisions",
          heading: "Pick your payroll",
          lede: "Choose one primary division. That lead becomes your mentor for the first two weeks. Add others if you like." },
        { id: "review",    label: "Review & send",
          heading: "Review and send",
          lede: "Check it over. You can go back to any step." }
      ],
      fields: {
        discordHandle: "Discord handle",
        characterName: "Character name",
        species: "Species",
        profession: "Profession",
        faction: "Faction",
        server: "Server",
        primaryDivision: "Primary division",
        otherDivisions: "Also interested in",
        availability: "Usually online",
        timezone: "Time zone",
        experience: "Experience with SWG",
        about: "Anything else",
        aboutPlaceholder: "What you're after, who you know here, what you want to build."
      },
      primaryTag: "Primary",
      alsoTag: "Also",
      detected: "detected",
      /* value = API enum (docs/data-model.md), label = what people see */
      factions: [
        { value: "neutral", label: "Neutral" }, { value: "imperial", label: "Imperial" }, { value: "rebel", label: "Rebel" }
      ],
      availability: [
        { value: "weekday_evenings", label: "Weekday evenings" }, { value: "weekend_evenings", label: "Weekend evenings" },
        { value: "daytime", label: "Daytime" }, { value: "late_night", label: "Late night" }
      ],
      experience: [
        { value: "brand_new", label: "Brand new" }, { value: "played_a_bit", label: "Played a bit" },
        { value: "returning_veteran", label: "Returning veteran" }, { value: "never_logged_off", label: "Never logged off" }
      ],
      success: {
        heading: "Application filed",
        body: "Filed as {ref}. The Director of Personnel reads every one; expect a Discord message within a day or two.",
        next: "While you wait, join the Discord and say hello."
      },
      errors: {
        offline: "The Czerka Network is unavailable right now. Your draft is saved on this device. Try again later, or generate text for the forum instead.",
        APPLICATION_OPEN: "You already have an application under review. A director will be in touch.",
        RATE_LIMITED: "Too many attempts. Wait a minute and try again.",
        VALIDATION_ERROR: "Some fields need attention.",
        generic: "Something went wrong sending your application. Your draft is saved on this device."
      }
    }
  },

  /* Czerka Network — shared by network/*.html, personnel.html, dossier*.html.
     apiBase: same origin on localhost (wrangler dev), the API host in production.
     enabled: false in production until the API is deployed; pages show "Network unavailable"
     and the header skips the sign-in check, so no failed requests are made.
     Always on for localhost, where `npm run dev` serves the API. */
  network: {
    enabled: /^(localhost|127\.0\.0\.1)$/.test(location.hostname),
    apiBase: /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "" : "https://api.czerkacorp.org",
    name: "Czerka Network",
    unavailable: "Network unavailable",
    unavailableBody: "The Czerka Network can't be reached right now. The public site still works.",
    retry: "Try again",
    signOut: "Sign out",
    signOutAll: "Sign out everywhere",
    reauth: "Your director access needs a fresh sign-in. It takes a second.",

    signin: {
      eyebrow: "Sign in",
      title1: "Corporate",
      title2: "access",
      title3: "terminal",
      lede: "The member side of Czerka. Sign up for operations, keep your personnel dossier and characters current, and see notices meant for employees. The public site stays public.",
      heading: "Identify yourself, contractor.",
      body: "We use your Discord account so there's no new password to forget. Your Czerka role comes from your roles in our Discord server.",
      cta: "Continue with Discord",
      handshake: "Handshake",
      scopes: [
        { ok: true,  title: "Your Discord username and avatar", body: "To label your dossier. Scope: identify." },
        { ok: true,  title: "Your roles in the Czerka server only", body: "To decide what you can see. Scope: guilds.members.read." },
        { ok: false, title: "No email, messages, or other servers", body: "We never post or read anything on your behalf." }
      ],
      notMember: "Not a member yet?",
      notMemberCta: "Apply to the Corporation",
      justLooking: "Just looking?",
      justLookingCta: "Back to the public site",
      fineprint: "Sessions last 30 days on this device. Sign out anywhere from Account settings. Unofficial fan community, not affiliated with Lucasfilm, Disney or Discord.",
      terminal: [
        { k: "route", v: "czerkacorp.org/network", s: "secure (TLS)" },
        { k: "identity provider", v: "Discord" },
        { k: "session", v: "awaiting credentials" }
      ],
      errors: {
        access_denied: "Sign-in was cancelled on Discord. Nothing was shared.",
        state_mismatch: "That sign-in link expired. Start again.",
        discord_unavailable: "Discord didn't answer. Try again in a minute."
      }
    },

    dashboard: {
      eyebrow: "Corporate network",
      greeting: "Welcome back,",
      nav: ["Dashboard", "Operations", "Personnel", "Divisions"],
      notices: "Notices",
      unread: "{n} unread",
      myOps: "My operations this week",
      noSignups: "You're not signed up for anything this week.",
      dossier: "Your dossier",
      editDossier: "Edit dossier",
      serviceRecord: "Service record",
      noRecord: "Nothing logged yet. Directors log commendations and ops attended.",
      orders: "Member orders",
      noOrders: "No open orders.",
      guestTitle: "You're signed in, but not on the payroll yet",
      guestBody: "Your Discord account isn't in the Czerka server with a member role. Apply, or ask a director in Discord.",
      applicantTitle: "Application under review",
      applicantBody: "A director will message you on Discord. You can fill in your dossier while you wait."
    }
  },

  /* personnel.html */
  directory: {
    eyebrow: "Personnel",
    heading: "Personnel directory",
    lede: "Members who chose to be listed. Each dossier shows only what its owner made visible to you.",
    search: "Search by name or character",
    filterDivision: "Division",
    filterFaction: "Faction",
    allDivisions: "All divisions",
    allFactions: "All factions",
    count: "{n} listed",
    signedOut: "Sign in to see members-only fields.",
    empty: {
      title: "No dossiers on file yet",
      body: "Members appear here after they sign in to the Czerka Network and choose to be listed.",
      cta: "Sign in to the network"
    },
    noMatch: {
      title: "No one matches",
      body: "Try a different name or clear the filters.",
      cta: "Clear filters"
    }
  },

  /* dossier.html, dossier-edit.html */
  dossier: {
    eyebrow: "Personnel dossier",
    employeeNo: "Employee no.",
    joined: "Joined",
    division: "Division",
    rank: "Rank",
    title: "Title",
    mentor: "Mentor",
    characters: "Characters",
    primary: "Primary",
    biography: "Biography",
    activities: "Preferred activities",
    serviceRecord: "Service record",
    timezone: "Time zone",
    discord: "Discord",
    hidden: "Hidden by owner",
    notFound: "This dossier doesn't exist or isn't visible to you.",
    ranks: { associate: "Associate", senior_associate: "Senior Associate", specialist: "Specialist", supervisor: "Supervisor", division_lead: "Division Lead", director: "Director", chief_executive: "Chief Executive" },
    tiers: { novice: "Novice", journeyman: "Journeyman", master: "Master", elite: "Elite" },
    games: { swg: "Star Wars Galaxies" },
    servers: { restoration: "SWG Restoration" },
    factions: { neutral: "Neutral", imperial: "Imperial", rebel: "Rebel" },
    factionStatus: { covert: "Covert", declared: "Declared", on_leave: "On leave" },
    privacy: { public: "Public", members: "Members", hidden: "Hidden" },
    edit: {
      eyebrow: "Your dossier",
      heading: "Edit dossier",
      save: "Save changes",
      saved: "Saved",
      addCharacter: "Add character",
      removeCharacter: "Remove character",
      makePrimary: "Make primary",
      nameTaken: "Another member already lists this name on this server. If it's yours, tell the Director of Personnel.",
      privacyHeading: "Who can see what",
      sessionsHeading: "Signed-in devices",
      thisDevice: "This device",
      revoke: "Sign out",
      deleteHeading: "Delete account",
      deleteBody: "Removes your dossier, characters and sign-ups. Type DELETE to confirm.",
      deleteCta: "Delete my account",
      notEditable: "Set by the board"
    }
  },

  /* network/board.html */
  boardConsole: {
    eyebrow: "Board console · Directors only",
    heading: "Applications",
    signedInAs: "Signed in as",
    tabs: { new: "Awaiting review", approved: "Approved", declined: "Declined", audit: "Audit log" },
    columns: { applicant: "Applicant", division: "Primary division", timezone: "Time zone", filed: "Filed", status: "Status" },
    statuses: { new: "New", needs_reply: "Needs reply", approved: "Approved", declined: "Declined" },
    empty: { title: "Queue clear", body: "No applications awaiting review." },
    forbidden: "The board console is for directors.",
    dialog: {
      eyebrow: "Form CZ-114 · Decision",
      approveTitle: "Approve {name}?",
      declineTitle: "Decline {name}?",
      mentor: "Assign mentor",
      mentorHint: "Defaults to the primary division's lead.",
      rank: "Starting rank",
      grantRoles: "Give Discord roles: {roles}",
      grantRolesHint: "Done by the Czerka bot. It can only grant these two roles.",
      createDossier: "Create a dossier from the application",
      createDossierHint: "{name} can edit or hide any field after first sign-in.",
      welcome: "Copy a welcome for #general",
      welcomeHint: "Off by default. Some people prefer a quiet start.",
      message: "Message to send {name} by Discord DM",
      messageHint: "The bot never sends messages. Copy this and send it yourself.",
      copy: "Copy message",
      copied: "Copied",
      reason: "Reason (only directors see this)",
      audit: "Logged to the audit log under your name.",
      cancel: "Cancel",
      decline: "Decline…",
      confirmDecline: "Decline application",
      approve: "Approve & send",
      alreadyDecided: "Another director decided this application while you had it open."
    }
  },

  footer: {
    fineprint: "A player association in Star Wars Galaxies. Unaffiliated with Disney or Lucasfilm; all marks belong to their owners. Aurebesh by Pixel Sagas, freeware licence. No liability accepted for gear lost during scheduled operations.",
    links: { forum: "Forum", discord: "Discord", apply: "Apply", network: "Czerka Network", server: "Server site" }
  }
};
