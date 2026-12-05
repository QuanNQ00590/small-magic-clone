# Small Magic (3D Browser Clone)

A 3D WebGL wizard spellcasting sandbox & AI duel game built with **Three.js**, **cannon-es**, and **TypeScript**, inspired by [Small Magic](https://smallmagic.app/).

## Features
- **3D Painterly Meadow**: Rolling terrain, winding dirt path, rotating windmill, swaying instanced grass & wildflowers, distant mountains, and floating magic motes.
- **Destructible Stone Structures**: Ancient archway, ruined walls, multi-story watchtower, and hamlet cottage built from individual physics blocks (`[R]` to reset).
- **9 Spells + Ward**:
  1. **FIRE** — Tap for ember bolt; hold to grow a blazing fireball.
  2. **FROST** — Channel freezing shards that chill foes & stone.
  3. **WIND** — Blast debris, push rivals, and deflect incoming spells.
  4. **GROWTH** — Raise stone & vine pillars from the meadow.
  5. **EXPLOSION** — Detonate a shockwave where your gaze lands.
  6. **SINGULARITY** — Conjure a gravity well that pulls blocks & wizards inward.
  7. **TORNADO** — Send a spinning cyclone sweeping across the meadow.
  8. **TIME** — Slow the world around you while moving at full haste.
  9. **CLEAVE** — Time stops; drag a line across the screen, let go to sever blocks & foes along the cut plane.
  - **Right-click** (slots 1–8): **Ward** shield to block/deflect spells.
- **Two Modes**: **Sandbox** and **Wizard Duel (vs AI · Best of 3)**.

## Controls
- `W A S D`: Move
- `Space`: Jump / Double Jump
- `Shift`: Dash (or Upward Dash with `Space`); hold to Sprint
- `Left Click`: Cast / Hold to charge (or Drag for Cleave)
- `Right Click`: Ward shield / Cancel Cleave
- `1`–`9` or `Mouse Wheel`: Switch spell
- `V`: Toggle First-Person / Third-Person view
- `R`: Reset the meadow
- `P` or `Esc`: Pause
- `M`: Toggle sound
- `H`: Hide/show bottom controls bar

## Local Development
```bash
npm install
npm run dev
```
