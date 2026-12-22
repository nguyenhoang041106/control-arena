# How it works

Control Arena runs three controllers side by side on the same simulated plant and lets you disturb them. This page explains the plants, the controllers, how the physics was checked, where each controller loses, and questions an interviewer is likely to ask.

Everything here is simulation. Nothing has run on real hardware.

## The layout

| Path | What is in it |
|---|---|
| `js/physics/` | The two plant models, integrated with fourth-order Runge-Kutta |
| `js/control/` | PID, LQR (with its own Riccati solver), the network, tuned gains and weights |
| `js/sim/` | One controller driving one plant: noise, delay, saturation, failure, score |
| `js/app/` | Drawing, plots, sliders |
| `train/` | Offline tuning and training, and the benchmark |
| `test/` | Physics and controller tests |

The page, the trainer and the benchmark import the same physics and controller files, so what was trained and measured is what runs in the browser.

Controllers run at 100 Hz and hold their output between updates. The physics takes five 2 ms steps inside each control step.

## The plants

### Cart and pole

A 1 kg cart on a 4.8 m rail carries a uniform 1 m, 0.2 kg rod. The motor applies a horizontal force of at most 15 N. The angle θ is zero upright.

```
(M + m)·ẍ      + m·l·cosθ·θ̈ = F − b·ẋ + m·l·θ̇²·sinθ
m·l·cosθ·ẍ     + (I + m·l²)·θ̈ = m·g·l·sinθ − c·θ̇
```

Upright is unstable: left alone, a small tilt grows roughly as e^(4.1·t), so it multiplies by about 60 every second. A run counts as failed when the pole passes horizontal or the cart reaches an end stop; the motor is then cut.

### DC motor

```
L·di/dt = V − R·i − Ke·ω
J·dω/dt = Kt·i − b·ω − load
```

R = 2 Ω, L = 10 mH, Ke = Kt = 0.1, J = 0.001 kg·m², b = 0.0002, voltage within ±12 V. This gives an electrical time constant of about 5 ms, a mechanical one of about 0.19 s and a no-load speed of about 115 rad/s. The task is speed control.

## How the physics was checked

`node --test test/*.test.mjs` compares the simulation with results that can be derived by hand.

| Check | Expected from theory |
|---|---|
| No friction, no force | Total energy stays constant |
| No horizontal force | Horizontal momentum stays constant |
| Small swing, cart held | Period 2π·√(J/(m·g·l)) |
| 2 rad swing, cart held | Elliptic-integral period, computed with the arithmetic-geometric mean |
| Small swing, cart free | Shorter period, from the coupled linear equations |
| Tiny tilt near upright | θ(t) = θ₀·cosh(λt) |
| Steady wind on a hanging pole | Rests at tanθ = −W/(m·g) |
| Forces and friction acting | Change in energy equals the work done |
| Halving the time step | Error falls about 16 times (fourth order) |
| Motor steady state | ω = (Kt·V − R·load)/(R·b + Kt·Ke) |
| Locked rotor | Current rises as (V/R)·(1 − e^(−tR/L)) |
| Speed step | Closed-form second-order response |
| Motor energy | Electrical input = losses + load work + stored energy |

These show the equations are solved correctly. They do not show the equations match a real rig: there is no stick friction, backlash, motor dynamics on the cart, or encoder quantisation.

## The controllers

### PID

A cart-pole has one input and two things to control. A PID on the angle alone keeps the pole up while the cart wanders to the end of the rail. So this is a cascade:

```
lean wanted = −(kx·x + kv·ẋ)          limited to ±0.25 rad
e           = θ − lean wanted
F           = Kp·e + Ki·∫e + Kd·θ̇
```

To get back to the centre the cart first has to move away from it slightly, so that the pole leans toward the centre. The outer loop asks for exactly that.

The integral stops accumulating while the output is at its limit and pushing further (anti-windup). On the motor, the D term acts on the measured speed, not the error, so a new target does not kick the voltage.

### LQR

1. Linearise the equations about upright: ẋ = A·x + B·F.
2. Convert to discrete time exactly for a held input (matrix exponential).
3. Choose costs: Q = diag(1, 0.1, 10, 0.1) for position, speed, angle, angle rate, and R = 0.01 for force.
4. Solve the discrete Riccati equation for P, here with a doubling algorithm in `linalg.js`.
5. Apply F = −K·x, with K = (R + BᵀPB)⁻¹·BᵀPA. With the defaults K is about [−9.3, −11.5, −75.6, −17.9].

It is optimal for the linear model with no limits and no noise. The real plant here has all three.

For the motor, the model also gives the voltage that should hold the target with no load, and LQR corrects deviations from it. The model knows nothing about the load: with 0.2 N·m and a 60 rad/s target the speed stays about 9 rad/s low. Adding the integral of the speed error as a third state (LQI) removes this. There is a checkbox for it on the page.

### Learned

A network with two hidden layers of tanh units:

| | Inputs | Size | Weights |
|---|---|---|---|
| Pendulum | x, ẋ, θ, θ̇ | 4-16-16-1 | 369 |
| Motor | error, speed, current, ∫error, target | 5-8-8-1 | 129 |

It was trained with a separable CMA-ES, an evolution strategy. Each generation it makes many slightly different weight vectors, runs each through the same random cases, and moves toward those with the lower cost. It uses no gradients, no value function and no knowledge of the physics.

| | Pendulum | Motor |
|---|---|---|
| Candidates per generation | 64 | 48 |
| Cases per candidate | 16 | 8 |
| Generations | 1200 | 1000 |
| Simulated episodes | about 1.2 million | about 380,000 |

Pendulum cases are 5 s long: cart within 1 m of centre, tilt within 0.35 rad (opened up gradually over training), some initial speed, sensor noise and one tap on the pole. Motor cases are 9 s: three random targets within ±90 rad/s held 3 s each, random loads up to 0.25 N·m, noise and 0 to 20 ms of actuator delay.

To retrain and re-measure: `node train/train.mjs` then `node train/benchmark.mjs`. Runs are seeded.

## How the comparison is kept fair, and where it is not

The score for the pendulum is the integral of x² + 0.1·ẋ² + 10·θ² + 0.1·θ̇² + 0.01·F². For the motor it is the integral of (e/50)² + 0.2·|e/50| + 0.05·(ΔV/12)².

- PID gains and network weights were searched on the same random cases.
- The pendulum LQR was not searched. It uses the score's own weights in its Q and R.
- The motor LQI weights were searched, like the PID gains.
- All three see the same measurements and the same noise, and have the same limits.
- The search spent far more simulation on the network than on the gains. That is inherent: it has hundreds of numbers to find instead of three to five.

## Results, and where the learned controller loses

Full table: the Scorecard tab, or `results/scorecard.txt`.

### Pendulum: roughly level with LQR, with three weak points

On 200 new cases of the practice kind the costs are PID 1.64, LQR 1.61, learned 1.58. I call that a tie. The shipped network survives a slightly harder push (2.3 N against 2.2 and 2.1), but a second training run managed only 2.0 N, so I do not count that as an advantage.

It loses here:

- **It does not return to the exact centre.** It settles 2.5 cm off (LQR 0, PID 0.1 cm). At rest the force must be zero, so the cart stops wherever net(x, 0, 0, 0) = 0, and nothing in training forced that point to be x = 0.
- **It settles slowest** from a 5° tilt: 1.82 s against 1.39 (PID) and 1.63 (LQR).
- **It cannot be inspected.** LQR's four gains can be read and argued about, and its stability on the linear model can be proved. 369 weights cannot.

### Motor: less accurate, and slow to finish the job

The network was trained three times with different random seeds. The page ships the first run. The last column shows the range over all three.

| | PID | LQR | Learned (shipped) | Learned (three runs) |
|---|---|---|---|---|
| Score on 200 new cases (lower is better) | 0.449 | 0.448 | 0.471 | 0.469 to 0.471 |
| Time to get back after a load lands | 0.15 s | 0.19 s | 1.69 s | 0.67 to 1.69 s |
| Error still there 6 s after the load (rad/s) | 0 | 0 | 0.64 | 0.04 to 0.64 |
| Speed lost when the load lands (rad/s) | 4.74 | 5.0 | 4.29 | 3.66 to 4.29 |
| Time to reach 60 rad/s | 0.18 s | 0.24 s | 0.35 s | 0.14 to 0.35 s |
| Overshoot on that step (rad/s) | 0.45 | 1.2 | 0 | 0 to 0.69 |
| Voltage jitter at 3× noise (V) | 1.81 | 1.56 | 1.12 | 1.12 to 1.97 |
| Longest delay with steady speed | 30 ms | 30 ms | 40 ms | 30 to 40 ms |

**What held in all three runs:** it scores about 5% worse than PID and LQR, it takes several times longer to remove a load error and leaves a little of it after 6 s, and it loses somewhat less speed at the moment the load lands. PID and LQI contain an exact integrator; the network has to build one out of tanh units, and what it built is weak.

**What did not hold:** how fast it reaches a new target, how much it overshoots, how noisy its voltage is and how much delay it tolerates. Those depend on the training run, so I make no claim about them. The shipped run happens to be the gentlest and slowest of the three. I kept it because it was the planned run, not one picked afterwards.

The pendulum network was trained twice. Both runs tie on score, stop a few centimetres off centre (2.5 and 4.2 cm) and settle slowest (1.82 and 2.57 s). Numbers for the extra runs are in `results/seeds/`.

### Two mistakes worth knowing about

**A limit that handicapped only the network.** The first motor network held a 4 rad/s error forever at negative targets. The code limited its error integral to ±15, and at those targets it needed more. PID and LQI limit their integral by the voltage, so the narrow number hurt only the network. The limit is now ±100.

**Practice episodes that were too short.** With each target held for 1 s, the retrained network was still 4.6 rad/s off 6 s after a change: nothing in practice lasted long enough for a slow approach to cost anything. With targets held for 3 s that fell to 0.05 rad/s. All three motor controllers were tuned again on the longer cases.

The motor score was also changed once. With squared error alone, staying a few rad/s off was nearly free, so the |e| term was added. Both changes were made after seeing benchmark results. That means the motor comparison is not a blind test: read it as the result of a few rounds of correction, not as a first-attempt measurement.

### Things all three share

- A steady wind pushes the cart far off centre: the pole has to lean into the wind, and without an integral on cart position a lean needs a position error. LQR's limit of 0.6 N is where that offset reaches the end of the rail. PID gives up earlier (0.44 N): at 0.46 N the transient overshoots into the end stop.
- None can swing the pole up from hanging. All three are stabilisers.
- Velocities are measured directly. A real rig would need to estimate them, which adds noise or lag.

## Questions you may be asked

**Why not a single PID on the pole angle?**
It controls one output. The angle would be held while the cart drifted into the end of the rail. A second loop on position is needed, or a method that handles all states at once.

**Why does the cart move the "wrong way" first?**
To travel right with the pole up, the pole must first lean right, which means moving the cart left. The system is non-minimum phase.

**What do Q and R do? What happens if R grows?**
Q prices state errors, R prices force. A larger R gives smaller gains: gentler, slower, less noisy, and a smaller range of recoverable tilts.

**What does the Riccati equation give you?**
The matrix P, where xᵀPx is the total future cost from state x under the best control. The gain follows from P.

**LQR is optimal. How can the network score lower?**
Optimal only for the linear model with unlimited force, no noise and an infinite horizon. The score uses 5 s runs with a force limit and noise. The gap is about 2% and I would not claim a win from it.

**Why discrete-time LQR?**
The controller runs at 100 Hz and holds its output for 10 ms. Designing in discrete time accounts for that.

**What is integrator windup?**
While the actuator is at its limit, the error persists and the integral keeps growing, then causes a large overshoot. Here the integral is frozen in that situation.

**Why did the network's first motor version fail to settle, and how did you find out?**
Two causes: an integral limit that was too tight, found by looking at the integral's value while the error persisted, and practice episodes too short to punish slow settling, tested by training again with longer ones.

**Why does LQR without integral action have an error under load?**
It is pure state feedback around a voltage computed for zero load. Holding against a load needs extra voltage, and feedback only supplies it if there is an error.

**Is the learned controller reinforcement learning?**
It is direct policy search: it optimises the policy from episode scores. It is not PPO or Q-learning; there is no value function and no per-step gradient.

**Why an evolution strategy?**
The network is tiny, episodes are cheap and it needs no gradient code. It would scale badly to large networks.

**Did the learned controller beat the classical ones?**
Not overall. It ties on the pendulum, and on the motor it scores about 5% worse and takes several times longer to recover from a load, though it loses a little less speed when the load lands. A linear motor is the easiest case for LQR, so there was little to gain.

**How much does the result depend on the training run?**
A lot for some measures. Over three motor runs, time to reach a target ranged from 0.14 to 0.35 s. One run is not enough to say a learned controller is faster or gentler than a classical one.

**What happens outside what it practised?**
In the tests tried (cart starting 2.2 m out, tilts to 38°, a 6 kg pole, 80 ms of delay) it did about as well as LQR or better. That is evidence from a handful of tests, not a guarantee.

**Why fourth-order Runge-Kutta at 2 ms?**
It is accurate far beyond what matters here, and the test confirms the error falls as the fourth power of the step.

**Would these gains work on a real pendulum?**
Not as they are. It would need measured masses and friction, a model of the cart motor, velocity estimation and probably friction compensation.

**What would you do next?**
Add integral action on cart position for wind; give the motor network a true integrator at its output; add an estimator so only positions are measured; then try it on hardware.
