# control-arena

PID, LQR and a learned controller on the same inverted pendulum and DC motor, in the browser. Push them, add wind, load, noise and delay, and watch which one holds.

![Three controllers balancing an inverted pendulum](docs/screenshot.png)

## Run it

It is a static page with no build step and no dependencies. It needs a web server because it uses JavaScript modules:

```
python -m http.server 8000
```

Then open http://localhost:8000.

## What it found (in simulation)

- On the pendulum the learned controller ties on score with PID and LQR, but settles slowest and stops 2.5 cm off centre.
- On the motor it scores about 5% worse and takes 0.7 to 1.7 s (over three training runs) to recover from a load, against under 0.2 s for PID and LQR.
- No controller handles a steady wind well on the pendulum: none integrates the cart position.

Numbers and reasons: [docs/how-it-works.md](docs/how-it-works.md) and [results/scorecard.txt](results/scorecard.txt).

## Develop

Needs Node 22 or newer.

| Command | Does |
|---|---|
| `node --test test/*.test.mjs` | Physics, controller and simulation tests |
| `node train/train.mjs` | Tunes the gains and trains both networks again (about 20 minutes on two cores) |
| `node train/benchmark.mjs` | Rebuilds the scorecard |
| `python tools/e2e.py` | Browser checks at four screen widths (needs `pip install playwright`, plus Chrome or `playwright install chromium`) |

## Publish

In the repository settings set Pages > Source to GitHub Actions, then push to `main`. The workflow runs the tests and publishes the page.
