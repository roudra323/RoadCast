# RoadCast — Map & Weather UI Upgrade Proposal

> **STATUS: DRAFT — NOT A FINAL DECISION.**  
> This document captures candidate UI/UX and WebGL map visualization enhancements currently under discussion. No architectural parameters, backend contracts, or frontend implementations from this proposal are finalized until explicitly approved.

---

## 1. Visual Problems Addressed

1. **Blocky Grid Cells & Disconnected Circles at Zoom:** Fixed-pixel circles separate into isolated dots at street zoom (`z12+`), while unblurred grid polygons appear overly geometric and blocky at corridor scale.
2. **Low-Realism Truck Indicator:** A plain circular marker or flat icon does not feel like a real Class-8 commercial tractor-trailer navigating highway curves.
3. **Control Ergonomics:** Weather layer selection (`Risk`, `Wind`, `Rain`, `Snow`), visibility, and basemap controls belong in the upper-right viewport corner, leaving the bottom bar focused cleanly on `0–48h` timeline playback.
4. **Long-Haul Situational Awareness:** Cross-country trips spanning 12–16+ hours naturally cross dusk, night, and dawn; static daytime lighting misses the real-world shift into night driving.

---

## 2. Weather Overlay & Animated Corridor Symbols

### 2.1 Smooth Doppler-Style Radar Overlay (60fps)
- Replace hard-edged square grid polygons with an interpolated, organic Doppler-style raster/canvas overlay softly masked to the active corridor.
- **Clear / `Low` conditions stay transparent** so the underlying highway network and map labels remain crisp and readable.
- **Zero squares and zero isolated dots** across all zoom levels (`z3` through `z22`), synced to the `0–48h` timeline slider without rebuilding source data.

### 2.2 Upper-Right Layer Controls (`Risk`, `Wind`, `Rain`, `Snow`)
Selecting any metric in the upper-right panel updates **both** the Doppler radar palette and the corridor weather icons cohesively:

| Selected Layer | Smooth Doppler Radar (`0–48h` Slider) | Animated Corridor Icons (Along Active Route) | Adaptive Scale Legend |
| :--- | :--- | :--- | :--- |
| **Risk** *(default)* | Hazard clouds (transparent when `Low` → amber → orange → red → crimson) | Displays each stretch's **winning condition** (`Sun` / `Crescent Moon`, `Wind Swirls`, `Rain Cloud`, or `Snow Cloud`) driven by backend `trigger_reason` | `Clear · Mod · High · Severe · No Travel` |
| **Wind** | Wind field plumes (transparent calm → teal → cyan → indigo → violet) | Emphasizes **animated Wind Swirls** along high-wind stretches | `Calm · 25 · 35 · 45 · 55+ mph` |
| **Rain** | Precipitation plumes (transparent dry → sky blue → cobalt → purple) | Displays **animated Rain Clouds** only where `rain_in_hr > 0` | `Dry · 0.10 · 0.25 · 0.50 · 1.0+ in/h` |
| **Snow** | Snowfall plumes (transparent none → ice cyan → periwinkle → indigo) | Displays **animated Snow Clouds** only where `snow_in_hr > 0` | `None · 0.5 · 1.0 · 2.0 · 3.0+ in/h` |

*Additional upper-right quick toggles:* Weather Overlay `ON / OFF`, Day/Night Sweep `ON / OFF`, Basemap Style (`Clean` Positron vs. `Streets` Liberty), and `2D / 3D` Camera Tilt.

### 2.3 Single-Source-of-Truth Symbol Mapping Rules
All hazard classification remains exclusively on the Python backend (`risk_engine.py`); TypeScript never duplicates threshold math:
- **Elevated Risk (`risk_level >= 2`):** Inspect backend `checkpoint.trigger_reason`:
  - Matches `Snow` → **Snow Cloud** (rotating snowflakes)
  - Matches `Rain` → **Rain Cloud** (animated slanted raindrops)
  - Matches `Wind` → **Animated Wind Swirls**
  - *(Ties prioritize visible precipitation: `Snow > Rain > Wind`.)*
- **Low Risk (`risk_level === 1`):** Inspect raw telemetry presence and solar daylight at `checkpoint.eta_utc`:
  - `snow_in_hr > 0` → Light Snow Cloud
  - `rain_in_hr > 0` → Light Rain Cloud
  - Otherwise → **Glowing Sun** (daytime arrival) or **Crescent Moon** (nighttime arrival).
- **Missing Forecast (`forecast_available === false`):** Omit icon rather than implying clear weather beyond the horizon.
- **Anti-Clutter Placement (`5–6` Zones):** Divide the selected corridor into 5–6 balanced interior zones (excluding the first/last ~8% near Origin/Destination pins) and pick each zone's **highest-`risk_level` checkpoint** so elevated weather pockets are always surfaced without crowding `10 mi` / `25 mi` routes.

---

## 3. 2.5D Articulated Semi-Truck & Live Overhead Callout

- **Articulated Tractor + 53' Trailer:** Compute two headings (`cabAngleDeg` at current route progress and `trailerAngleDeg` slightly trailing behind the fifth wheel) so the 53' corrugated white trailer physically bends around highway curves behind the crimson Class-8 sleeper cab.
- **2.5D Miniature Rig Detail:** Extruded side walls, soft ground drop shadow, dual rubber tires, chrome bumper/fuel tanks/exhaust stacks, side mirrors, tinted windshield, and a pulsing cyan telemetry beacon on the cab roof.
- **Auto Headlights:** Warm twin headlight cones illuminate automatically whenever the truck's interpolated position enters twilight or night.
- **Live Horizontal Weather/Risk Callout:** Floating pill directly above the moving truck displaying the current `Risk` color badge, interpolated `Mi <mile>`, wind speed (`mph`), and active rain/snow rates (`in/hr`).

---

## 4. Astronomical Day/Night Terminator Sweep

- Pure client-side solar-position geometry anchored to `base_utc + hourIndex * 3600` (zero extra API calls and zero basemap style reloads/tile flashing).
- Draws a soft, translucent midnight-navy night shadow with a warm amber dusk/dawn edge sweeping smoothly east-to-west across the corridor as the `0–48h` forecast plays.
- Updates a live `☀️ Day` / `🌅 Twilight` / `🌙 Night` indicator on the bottom playback scrubber and toggles cleanly on/off from the upper-right controls.

---

## 5. Camera Modes (`2D` Default + `3D` Tilt + Optional Follow Truck)

- **Default `2D` (`pitch: 0°`, Positron clean basemap):** Ideal for comparing up to 3 routes side-by-side without perspective distortion and clicking exact checkpoints.
- **Smooth `3D` Tilt (`pitch: 48°`, `maxPitch: 60°`):** One-click toggle smoothly eases camera pitch for an immersive chase view during forecast playback while avoiding heavy 3D terrain meshes to maintain 60fps performance.
- **Optional `Follow Truck` Toggle:** Smoothly centers/tracks the moving articulated semi-truck through weather fronts during `1×` / `2×` playback.

---

## 6. Corridor & Pin Polish

- **Glowing Risk-Colored Selected Route:** Soft outer aura + high-contrast dark casing + risk-colored inner highway segments, contrasted against dashed gray alternative corridors.
- **Hazard-Emphasized Checkpoints:** `High`, `Severe`, and `No Travel` circles render progressively larger than `Low` checkpoints so dangerous stretches stand out immediately, keeping hover/click popups active.
- **Glossy 3D Teardrop Pins:** Distinct green (Origin) and crimson (Destination) teardrop pins with soft ground shadows and crisp high-contrast city labels.

---

## 7. Open Decisions to Confirm Before Implementation

- [ ] Weather visualization combination: **Smooth Doppler Radar + Animated Corridor Icons** *(draft recommendation)* vs. Radar-only / Icons-only.
- [ ] Truck sprite style: **2.5D Articulated Crimson Cab + White Trailer** *(from reference SVG)* vs. simplified top-down truck.
- [ ] Default camera pitch & controls: **2D by default with 1-click `3D` toggle** + optional **Follow Truck** button.
- [ ] Day/Night terminator sweep: **Enabled by default** with upper-right `ON / OFF` toggle.
- [ ] Reference prototype location: [map_design_preview.html](file:///Users/asirshahriarroudra/.gemini/antigravity/brain/f9008418-d291-46e6-a715-8fcc44e4615d/map_design_preview.html).
