# Progress

Last updated 23 December 2026.

## Milestones

| | Milestone | State |
|---|---|---|
| M1 | Cart-pole and DC motor models, checked against analytical results | Done |
| M2 | PID and LQR | Done |
| M3 | Learned controllers trained offline, benchmark of all three | Done |
| M4 | Browser arena with live disturbances, plots and explanations | Done |
| M5 | Docs, interview questions, publish workflow | Done |

## What was checked

- `node --test test/*.test.mjs`: physics, controllers, simulation, scoring rules.
- `python tools/e2e.py`: the real page in Chrome at 1280, 1024, 390 and 320 px wide, including real touch dragging on the phone sizes.
- Every slider at its extremes: no numerical failure.
- The GitHub Pages workflow ran successfully, and the published page loads with no console errors.

## Not checked

- No real phone and no browser other than Chrome.
- No real hardware.
- No independent review of the code.

## Results in short

- Pendulum: the learned controller ties on score, settles slowest and stops a few centimetres off centre.
- Motor: the learned controller scores about 5% worse and is much slower to recover from a load.
- Motor networks were trained three times, the pendulum network twice. Outputs are in `results/seeds/`.

## Next steps

1. Run it: `python -m http.server 8000`, open http://localhost:8000.
2. Read `docs/how-it-works.md` until you can explain the results without it.
3. Check the published page on a real phone.

## Ideas not done

- Integral action on cart position, so wind no longer shifts the cart.
- State estimation from position measurements only.
- Swing-up from hanging.
- A motor network with an exact integrator at its output.
