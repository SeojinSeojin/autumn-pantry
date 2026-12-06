# Asset Credits

Autumn Pantry uses only assets that allow commercial use. All third-party files are stored locally under `public/assets/`; nothing is loaded from external URLs at runtime.

A machine-readable manifest with file sizes and SHA-256 hashes is generated at `public/assets/manifest.json` (`node scripts/build-manifest.mjs`).

## Required attributions (CC-BY)

- Acorn by Poly by Google [CC-BY 3.0] (https://creativecommons.org/licenses/by/3.0/) via Poly Pizza (https://poly.pizza/m/cQ-FnrdHHVw)
- Pinecone by Poly by Google [CC-BY 3.0] (https://creativecommons.org/licenses/by/3.0/) via Poly Pizza (https://poly.pizza/m/9afIin1wLCy)
- Basket by Poly by Google [CC-BY 3.0] (https://creativecommons.org/licenses/by/3.0/) via Poly Pizza (https://poly.pizza/m/a0umk-CRRwo)

## Third-party assets

| Asset | Author | License | Files | Source |
|---|---|---|---|---|
| Cute Squirrel (Cozy Animals Kit) | Grab3D | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) | `characters/squirrel.glb` | [link](https://grab3d.com/models/animals/cute-squirrel/) |
| Acorn | Poly by Google | [CC-BY-3.0](https://creativecommons.org/licenses/by/3.0/) | `food/acorn.glb` | [link](https://poly.pizza/m/cQ-FnrdHHVw) |
| Pinecone | Poly by Google | [CC-BY-3.0](https://creativecommons.org/licenses/by/3.0/) | `food/pinecone.glb` | [link](https://poly.pizza/m/9afIin1wLCy) |
| Basket | Poly by Google | [CC-BY-3.0](https://creativecommons.org/licenses/by/3.0/) | `furniture/basket.glb` | [link](https://poly.pizza/m/a0umk-CRRwo) |
| Food Kit (grapes) | Kenney (kenney.nl) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) | `food/berries.glb`, `food/Textures/colormap.png` | [link](https://kenney.nl/assets/food-kit) |
| Nature Kit | Kenney (kenney.nl) | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 36 files in `environment/*.glb` | [link](https://kenney.nl/assets/nature-kit) |

### Why these assets, and how they were modified

**Cute Squirrel (Cozy Animals Kit)** — The cutest free squirrel found: big eyes, blush cheeks, cream belly and large curled tail; textured, commercially usable without restriction.

*Modifications:* Static sculpt rigged at runtime: procedural skeleton (hips, chest, head, 4-bone tail) with computed smooth skin weights; eye meshes re-parented to the head bone for blinking; all animation is procedural. Roughness raised for a matte look. Geometry unmodified on disk.

**Acorn** — Iconic golden acorn with cap and stem; reads clearly at small sizes.

*Modifications:* Texture colours baked into vertex colours at load time, slight desaturation, merged into one geometry, normalised in size/pivot. File unmodified on disk.

**Pinecone** — Distinct scaly silhouette, unmistakable from the round nuts.

*Modifications:* Texture baked into vertex colours and tinted toward dusty olive so it is distinguishable from acorns and chestnuts; normalised size/pivot. File unmodified on disk.

**Basket** — Simple woven basket that becomes the squirrel's pantry basket.

*Modifications:* Recoloured from pink to warm wicker via vertex-colour baking; normalised size. File unmodified on disk.

**Food Kit (grapes)** — Clustered-berry silhouette used for the berries food type.

*Modifications:* Palette texture baked into vertex colours, fruit shifted to muted elderberry purple and leaf to sage; normalised. Files unmodified on disk (grapes.glb renamed to berries.glb).

**Nature Kit** — Consistent low-poly autumn trees, stumps, logs, mushrooms, fences, rocks, grass and flowers.

*Modifications:* Original materials replaced with an art-directed autumn palette (per-material colour map with per-prop variation), baked into vertex colours and merged into two meshes (solid props, swaying foliage). Files unmodified on disk.

## Original / procedural content

Created for this project (same license as the game source):

- **Chestnut, toadstool mushroom** — Built from lathe geometry with vertex colours (no suitable free chestnut existed; free mushrooms were too crude at play size). (`src/render/foodModels.ts`)
- **Wooden puzzle tray, tree-slice stumps, leaves, snow, ground, wood-grain textures** — Procedural geometry and canvas textures. (`src/render/boardModel.ts, src/render/environment.ts, src/app/GameView.ts`)
- **All sound effects, ambience and music** — Synthesised at runtime with the Web Audio API; no audio files are shipped. (`src/audio/audio.ts`)
- **UI icons, logo, food silhouettes** — Original inline SVG. (`src/ui/icons.ts`)

## Fonts

- **Fredoka** by The Fredoka Project Authors — OFL-1.1 (https://github.com/hafontia/Fredoka-One), bundled via `@fontsource/fredoka`
- **Nunito** by The Nunito Project Authors — OFL-1.1 (https://github.com/googlefonts/nunito), bundled via `@fontsource/nunito`

## Code

- **three.js** — MIT (https://threejs.org)
- Development-only agent skills in `.claude/skills/` (MIT): majidmanzarpour/threejs-game-skills, setcodes/gamedev-skills. Not shipped in the build.

## Candidates evaluated but not used

- Animundo "Red squirrel" (CC BY 4.0, rigged with eat/idle/run/sleep/walk) — downloaded and inspected; rejected because its angular look was less endearing than the Grab3D model.
- Polyducks squirrel (itch.io) — paid with custom restrictions; not used.
- Other Poly Pizza acorns/hazelnuts and Kenney food items — evaluated in the dev asset inspector; not shipped.
