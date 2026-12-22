# Decisions

Made without the owner present, on 22 December 2026. Change any of them.

| Decision | Reason | Rejected |
|---|---|---|
| Plain HTML and JavaScript, no build step | Opens on any static host; every file can be read as shipped | A framework and bundler |
| Train in Node with the page's own physics files | One copy of the physics, so training and browser cannot drift apart | Training in Python or C with a second copy of the model |
| Evolution strategy (separable CMA-ES) | Small network, cheap episodes, about 60 lines, no dependencies | PPO; copying LQR's outputs, which would only have imitated LQR |
| Balance only, no swing-up | The task asked for balancing, and it keeps all three on equal terms | Swing-up, which PID and LQR cannot do as they stand |
| Cascaded PID on the pendulum | One force, two things to control | A single PID on the angle, which lets the cart run off the rail |
| Three controllers race at once with the same disturbance and noise seed | A difference on screen is then the controller's doing | One selectable controller at a time |
| PID gains tuned by search on the same score as the network | Stops a poor hand tune from flattering the other two | Hand-picked gains |
| Motor score includes a small absolute-error term | Squared error alone hardly penalised a lasting error | Squared error only (first version) |
| Motor targets held 3 s each in practice | With 1 s the network was still 4.6 rad/s off after 6 s; with 3 s, 0.05 | 1 s per target (first version) |
| Motor cases include 0 to 20 ms of delay | Without it the tuned gains oscillated with 10 to 20 ms of delay | Tuning with no delay |
| Physics tests compare with analytical results | They can fail for a real reason | Comparing with stored output of the same code |

## Measurement mistakes found and fixed

- The first practice cases were so violent that LQR failed in 144 of 200; the search was then meaningless. Starts and taps were reduced.
- The wind test required the pole within 10° of upright, but a wind needs a steady lean. It now requires only no fall and no end stop.
- The motor network's integral limit (±15) caused a permanent error at negative targets. It is now ±100.
- The motor rows first said "steady error" though they read the value after 6 s, while it was still falling. They now say so.
