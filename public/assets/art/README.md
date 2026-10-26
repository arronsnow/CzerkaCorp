# Czerka site art

All files here are original, hand-written SVG made for this unofficial fan guild site. No raster embeds, no external references, no fonts, no animation. The Czerka-style mark inside some files is a vector redraw of `brand/czerka-logo-gold.png` (gold `#FFCC33`).

Palette: deep space `#080B10`, carbon `#131920`, titanium `#26303A`, Czerka red `#B51F29`, amber `#D9A441`, logo gold `#FFCC33`, holo cyan `#68C9E3` (handshake only).

| File | viewBox | Ids for the page |
|---|---|---|
| `foundry-wide.svg` | 1920×1080 | `#pylon`, `#docking-ring`, `#freighter-lane`, `#planet-limb`, `#foundry`; class `beacon` on the pylon tip light. Left ~40% is darkened for headline copy. |
| `foundry-mobile.svg` | 390×620 | same ids as wide. Foundry centred, limb lowered to ~y290, bottom fades to `#080B10` for copy. |
| `insignia-acquisitions.svg` | 120×120 | division DIV-01 (target + loot diamond) |
| `insignia-security.svg` | 120×120 | DIV-02 (shield + chevrons) |
| `insignia-logistics.svg` | 120×120 | DIV-03 (gear + crate) |
| `insignia-prospecting.svg` | 120×120 | DIV-04 (survey arcs + drill) |
| `insignia-frontier-ops.svg` | 120×120 | DIV-05 (starfighter + orbit) |
| `operative-silhouette.svg` | 560×900 | `#halo` (targeting rings; hide with `#halo{display:none}` when inlined), `#helmet`, `#visor` |
| `handshake-holo.svg` | 600×600 | `#globe`, `#handshake-arc` (gold progress arc), `#hands` |
| `op-harvest.svg` | 560×240 | Harvester maintenance |
| `op-escort.svg` | 560×240 | Convoy escort / space patrol |
| `op-crafting.svg` | 560×240 | Crafting clinic |

Division ids are slugs of the names in `public/content.js` (`divisions.items[].name`), lowercased with spaces as hyphens: `acquisitions`, `security`, `logistics`, `prospecting`, `frontier-ops`.

Ids are only reachable from CSS/JS when the SVG is inlined or loaded with `<object>`; via `<img>` it renders as a picture only. Every file has a `<title>`; use `alt=""` when the art is decorative next to visible text.
