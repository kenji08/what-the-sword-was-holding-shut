# What the Sword Was Holding Shut

A boss fight for Decentraland (SDK7), made for the jam GAME OVER 2026: The Final Boss Fight. World: `rgl4.dcl.eth`.

You were exploring a cave. Deep inside, a sword stood in the rock. You pulled it out, and somewhere far ahead something heavy opened. Further in, a giant warrior appeared: GARAN, a 7.5 m stone warrior with an axe.

(The folder is still called `sword-test`: it started as a feel test for the sword.)

## License
- The source code (`src/`, `synth.py`, `make_placeholders.py`, the config files) is under the MIT License (`LICENSE`).
- Third-party assets keep their own licenses, listed under "Third-party assets" below.
- The art, models, cut-ins and music made by nmkenji for this game (listed under "The giant", "Art" and the music line) are © 2026 nmkenji and are not covered by the MIT License. They are here so the scene can be built and run.

## Play
In Decentraland: https://decentraland.org/jump/?realm=rgl4.dcl.eth (the desktop app is recommended).

Controls: WASD move, SPACE jump, E / click swing, F special move, 1 pause (or the PAUSE button, top right). One run takes about 3–5 minutes.

## Run it locally
1. Install the Decentraland desktop app and Node 24.
2. `npm install`
3. `npm run start` — builds the scene, starts a local copy of the scene's multiplayer server (the leaderboard runs on it) and opens the desktop app at the scene. If the app was already running, quit it first; or open it yourself with `decentraland://realm=http%3A%2F%2F127.0.0.1%3A8000&position=0%2C0&dclenv=org&local-scene=true`.

## The giant
- `assets/models/giant/*.glb` — seven pieces (body, forearms, thighs, shins) cut from one model so the code can bend the elbows and knees. The axe is part of the right forearm.
- Made from `design/giant_front.png` (concept art generated with Pollo / GPT Image) on Microsoft's TRELLIS.2 Hugging Face demo (https://huggingface.co/spaces/microsoft/TRELLIS.2). TRELLIS.2's code and weights are MIT (https://github.com/microsoft/TRELLIS.2). Cut, scaled to 7.5 m and exported in Blender. The Blender work files (`*.blend`) are not in this repository.
- `assets/models/giant.glb` is the uncut model, kept for reference and left out of the scene by `.dclignore`.
- Joint positions measured on the model live at the top of `src/boss.ts`. If the model is replaced, measure them again.

## Pillars and hearts
- The three whole pillars on the road break after 3 sword hits (`src/pillars.ts`, numbers in `PILLAR`). Each leaves a heart by the road; walking over it gives back one heart, only while you are missing one. A retry stands them up again.

## Leaderboard
- The champions' stone — a 16 m black slab leaning on the west cliff, ahead and to the left of the start — lists the top 10 (the win screen shows them too). Points, higher is better: 10,000 − 20 per second of clear time (giant lands → giant falls) − 300 per hit taken + 100 per sword hit on a weak spot (arm, foot, head) + 500 per special move that lands. Never below 0. Each wallet keeps its best. The server works the points out from the four counts. Code: `src/leaderboard.ts` (numbers in `BOARD`).
- It needs the scene's authoritative server, so the project is on the auth-server SDK (`@dcl/sdk@7.34.1-45870774320.commit-456d0c1`, the `auth-server` tag on npm; `scene.json` has `authoritativeMultiplayer: true`). Decentraland hosts the server; `npm run start` runs one locally.
- The server copy of the scene runs only `initServer()`: it ranks the scores players send when they win, keeps them in scene `Storage` (key `board2`; `board` held the earlier time-based scores) and syncs the board to everyone. It can't check a client is honest; it only drops impossible counts (under 15 s, more than 5 hits taken, more than 80 weak-spot hits or 20 specials) and repeats within 20 s.
- The last version before the switch (SDK 7.33.0, no leaderboard) is in `_backup/2026-11-29_before-leaderboard/` (left out of the scene by `.dclignore`). To go back: copy its `src/`, `package.json`, `package-lock.json`, `scene.json` back and run `npm install`.

## Third-party assets
- `assets/models/sword.glb`, `assets/models/sword_attack_emote.glb` — Decentraland Creator Hub asset pack (Smart Items → Sword), by Decentraland Foundation.
- `assets/models/props/rock_stand.glb`, `rock_lying.glb` — "Boulder 01" by Rico Cilliers, Poly Haven (https://polyhaven.com/a/boulder_01), CC0. Decimated to about 2,300 faces and scaled to a 1 m box in Blender. `slab_black.glb` (the champions' stone) is `rock_stand.glb` with a near-black base colour factor added to its material.
- `assets/models/props/cliff.glb`, `cliff_lo.glb` — "Mountainside" by Dario Barresi and Rico Cilliers, Poly Haven (https://polyhaven.com/a/mountainside), CC0. Decimated to about 3,400 / 1,700 faces. Laid out as the pit's walls and overhead rim in `src/cave.ts`.
- `assets/models/props/pillar_whole.glb`, `pillar_broken.glb` — modelled in Blender for this scene, textured with "Stone Wall 05" by Charlotte Baglioni, Poly Haven (https://polyhaven.com/a/stone_wall_05), CC0.
- `third_party/kenney-rpg-audio/` — "RPG Audio" by Kenney (kenney.nl), CC0, with its license. The earlier blade sounds were made from it (knifeSlice(2).ogg ×1.6 + thump.mp3 ×0.6); since 2026-11-30 the game no longer uses them.
- `assets/audio/bgm_fall.mp3` — "Before the Great Fall", made by nmkenji with Gemini (Lyria 3.5). The original (68 s) is `design/Before the Great Fall.mp3`; this copy is 12.0–57.0 s of it (the full-strength part, skipping the quiet intro and the ending) with 57–59 s crossfaded over 12–14 s, so it loops: 45 s.
- `assets/audio/bgm_rite.mp3` — the earlier music, "The Final Rite" (nmkenji with Suno, Pro plan). No longer used; left out of the scene by `.dclignore`.
- `assets/fonts/im-fell-english-sc.ttf` — "IM FELL English SC" by Igino Marini (Google Fonts file IMFeENsc28P.ttf, renamed to lower case only) (via Google Fonts, https://github.com/google/fonts/tree/main/ofl/imfellenglishsc), SIL Open Font License 1.1. Unmodified. License in `third_party/im-fell-english-sc/OFL.txt`. Used for the boss name, banners and tips.
- `thump.mp3`, `charge.mp3` (special move charging), `special.mp3` (special move landing), `axe.mp3` (the giant's axe or foot coming through), `win.mp3` (victory), `crack.mp3` (a pillar breaking), `heal.mp3` (a heart picked up) and `pull.mp3` (the sword coming out of the rock: creak, grind, the blade tearing loose at 1.6 s; it replaced make_placeholders.py's scrape + bell-like ring) are synthesised by `synth.py` (no third-party material).
- All sound effects play `global` (same loudness wherever the camera is) and are restarted with `createOrReplace` (`fire()` in `src/util.ts`). The music is at 0.3 (`MUSIC` in `src/boss.ts`).

- `hit1.mp3`, `hit2.mp3` (the sword hitting the giant; `hit2` is the same sound pitched 7% lower), `swing.mp3` (a swing), `collapse.mp3` (the giant falling) and `zun.mp3` (the axe slam and the body hitting the ground) — made by nmkenji with ElevenLabs (Sound Effects), 2026-11-30. Trimmed, faded and levelled with ffmpeg. The versions they replaced are in `_backup/2026-11-30_before-elevenlabs-sfx/`.

## Art
- `assets/cutin/pull_01..07.jpg` — the sword-pull cut-in, frames picked from a video made by nmkenji with Flow (`design/cutin_pull_src.mp4`), cropped to 2:1, 1024x512. Frame times: `TUNE.frameTime`.
- `assets/cutin/special_01..09.jpg` — the special-move cut-in, played over the charge, from `design/cutin_special_src.mp4` (made by nmkenji with Flow; 640x360 source, scaled up). Frame times: `TUNE.specialFrameTime`.
- `assets/cutin/gameclear.png` — the GAME CLEAR picture (words painted in), AI-generated by nmkenji with Gemini. Original 1344x756 in `design/gameclear_src.jpg`, cropped to 2:1 and scaled to 1024x512.
- `images/scene-thumbnail.jpg` — the scene's thumbnail (key art with the title), AI-generated by nmkenji with Gemini. Original in `design/thumbnail_src.jpeg`.
- `assets/cutin/gameover.png` — the GAME OVER picture (words painted in), AI-generated by nmkenji with Gemini. Original 1344x756 in `design/gameover_src.jpg`, cropped to 2:1 and scaled to 1024x512.

## Placeholders (made by `make_placeholders.py`, no third-party material)
- `assets/cutin/pull_01..04.png` — the old placeholder cut-in, no longer used (left out by `.dclignore`).
- `boss_land.mp3`, `bgm_boss.mp3` (150 BPM, 8 bars, loops; no longer used, replaced by `bgm_rite.mp3`).
