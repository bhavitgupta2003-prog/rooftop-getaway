# Rooftop Getaway

A mobile rooftop-escape runner. You stole the loot; **the Hunter** chases you across the city. After every section an AI brain studies your mistakes, picks the next rooftop section to test your weak skill, sets the Hunter's speed and radios a taunt and a tip.

## Run it locally

```bash
npm run dev
```

Open http://localhost:3000. Without an API key the Hunter uses its **rule-based fallback** (same data, simple rules). To switch on the AI, copy `.env.example` to `.env.local` and add the key as `ANTHROPIC_API_KEY`: an OpenRouter key (`sk-or-…`, the course key) runs **Gemini 3.5 Flash Lite** through OpenRouter; an Anthropic key (`sk-ant-…`) runs **Claude Haiku 5.5**. See `shared/ai-connection.js`.

## Deploy to Vercel

Import the folder as a project (Framework preset: **Other**), add `ANTHROPIC_API_KEY` (the OpenRouter or Anthropic key) under Settings → Environment Variables, and deploy. `api/hunter.js` becomes a serverless function automatically.

## How it plays

| Component | In the game |
|---|---|
| Concept | Heist getaway across rooftops |
| Objective | Reach the escape helicopter |
| Player mode | Human vs AI: you are the thief, the AI controls the Hunter. Multiplayer: race a bot (Rookie, Pro or Legend), split screen for two on one device, or an online room for up to 4 friends |
| Online rooms | One player creates a room and shares the 4-letter code or invite link (`?room=CODE`). Browsers connect directly over WebRTC (PeerJS, vendored in `vendor/`, MIT licence), so no game server is needed on Vercel; PeerJS's free public broker only introduces the players and its relays carry the race when two phones cannot connect directly. The host's game builds the course with the AI Hunter and sends each section to the others, so everyone runs the same rooftops; each phone sends its runner's position 15 times a second (`src/net.js`) |
| Missions | Three personal missions at a time, set by the AI from your weak spots (`api/missions.js`). The game keeps a small profile of your last solo runs in the browser; the endpoint turns it into weakness tags, retrieves matching mission templates (RAG data set 3: `shared/missions.js`), and the AI model picks three, sets each target and stage, and writes a one-line reason with your numbers. Every field is validated; without a key, or if the AI fails or takes over 5 s, the same rules pick them. Missions are checked at the end of each solo run and pay cash; a new set comes once all three are done |
| Shop | Cash (bags + mission rewards) buys permanent upgrades (Dash battery, Quick charge, Cash magnet, Second chance), extra lives and outfits (`shared/shop.js`). Upgrades work in solo runs only, so races stay fair. The shop's advice comes from the AI (`api/shop.js`): weakness tags from your last runs → retrieve the items that fix them and you can still buy (RAG data set 4) → the model picks one with a reason → validated → rules if the AI fails. The Hunter gets a gear score (0–9) and chases better-equipped players harder |
| Levels | Three different worlds: Old City Bazaar (sunset, domes, laundry, kites) → Glass Tower District (night, glass skyscrapers, helipads, traffic below) → Storm Harbour (rain, stacked shipping containers over the sea, cranes, lighthouse). Each is faster with more sections and a faster Hunter |
| Lives | 3; falling or getting grabbed costs one, you restart from the last checkpoint |
| Scoring | 1 per metre + 50 per cash bag + 500 for escaping + 100 per life left + time bonus |
| Win / lose | Reach the helicopter / lose all lives |
| Replay | Retry a level, replay any unlocked level, best score saved |
| Mobile | Landscape; tap right = jump, tap left = slide, swipe right = dash, swipe left = brake (keyboard: ↑ ↓ → ←) |
| Dash | Lasts 1 s at 1.5x speed. Charges (max 3) refill every 5 s; 3 clean clears in a row give one at once |
| Speed | Run speed rises through each level, up to +30% (by distance or after 70 s, whichever is first), and never drops back |
| Parkour | Automatic vaults, dive vaults, ledge climbs and landing rolls; tap jump in mid-air to flip (+25) or double flip (+75); an unfinished flip means a sloppy landing |
| Combo | Clean clears (+5), perfects (+30), flips, rolls, close calls (+50), ziplines (+40), hero leaps (+40) and counters (+100) build a combo; points multiply up to x5; a hit, fall or sloppy landing breaks it. Shown separately as "Style" in the result tally |
| Set-pieces | Hero leaps: slow motion over big gaps (flips x2). Ziplines on some downward gaps. Counter-kick: when the Hunter is about to grab you, time slows and one tap kicks him back (12 s cooldown). Pigeons scatter as you pass |
| Finale | Reach the helicopter: a slow-motion shootout (letterbox, bullet time), then you climb the ladder and fly off. Tap to skip |
| Look | Hand-drawn city in code: 3 parallax skyline layers, rooftop props, string lights, power lines, searchlights; dust, fog or rain with lightning per level |
| Feedback | Perfect timings, close calls, rising streak tones, particles, screen shake |
| Audio | Synthesized effects and music (src/audio.js); Hunter taunts and driver tips can be read aloud with the browser's speech voices (Voice is off by default; turn it on from the home screen). Music, Effects and Voice can each be switched on or off |
| Timer | Speed bonus shrinks every second |

## How the AI works

Follows the submitted component map:

```
1-3  Player runs a section; the game tracks hits, jump timing, catches, lives (src/main.js)
4    Game posts the stats to /api/hunter while the next section is still playing
5    Identify weakest skill + mistake tags (api/hunter.js)
6    RAG: tag match against 10 rooftop sections (shared/library.js) and 15 tips (shared/tips.js)
7    Build the prompt: stats + matches + rules
8    The AI model (Gemini 3.5 Flash Lite via OpenRouter; Claude Haiku 5.5 with an Anthropic key) returns JSON: sectionId, hunterSpeed, focusSkill, taunt, tipId, tip
9    Validator checks JSON, section ID, speed band, text length and wording
9a   Rule-based fallback if the reply is invalid or slower than 4 seconds
10   Human review gate: only sections and tips marked `approved: true` can ever be picked
11   Game loads the section and sets the Hunter's speed
12   Game shows the taunt and the tip
13   localStorage saves only best score and unlocked level
```

Pause the game to see the **Hunter's brain log**: the mistakes it saw, what it looked up, what it decided and whether the validator passed it.

Kept in the code but switched off for the MVP (`FEATURES` in src/main.js): same-phone 2-player race and smoke-bomb power-ups.
