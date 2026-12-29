# Loop Depot

A 3D bus-jam puzzle for the web. Tap a bus with a clear road. It drives to a bay and
collects riders of its own colour from the turning belt. Empty the lot before the bays jam.

This folder is independent of the Shopify theme in the rest of the repository.

    npm start    # http://localhost:5173 (needs Python 3; any static server works)
    npm test     # Node 20+; no packages to install

There is no build step. three.js 0.170.0 is in `vendor/`.

| File | Job |
| --- | --- |
| `src/core.js` | Rules. Pure functions on a plain JSON state, fixed 60 Hz tick, no DOM |
| `src/levels.js` | Level list, seeded lot generator, rider order |
| `src/view.js`, `src/models.js` | three.js scene. Reads the state, never changes it |
| `src/main.js` | Input, HUD, dialogs, save in localStorage |
| `src/sound.js` | Web Audio synth, no audio files |

## Level rules

- Buses are placed in reverse. Each new bus must have a clear exit, so a lot can always be emptied.
- Riders follow one legal exit order, then rows are mixed over a short distance. The tests play
  this order on every level to prove that it wins without a power-up.
- `active` and `hold` set the difficulty: how many colours arrive together, and for how many buses.
- `npm test` prints the win rate of a bot that taps at random. Check it when you add a level or a seed.
