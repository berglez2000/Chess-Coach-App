# Stockfish performance on the server

Tracks the work to make Stockfish as fast as possible on the production VM, and to spend that speed on deeper game reviews. Update this file at the end of every session: task status, the measurement log and the session log.

Last updated: 2026-12-30.

## Goal

Game reviews are searched as deeply as those of Lichess and Chess.com and still finish in a time a user will wait for, and the analysis board and play mode search as deep as the hardware allows. Since 2026-12-30 the depth of a review is the first aim: a review was searched at depth 12 until then and is at depth 18 now, still below Lichess (see "Review depth compared" in the measurement log), and the speed tasks below are what pays for more. These numbers describe it:

| Metric | What it tells us | How it is measured |
|---|---|---|
| Nodes per second, 1 thread | Raw speed of one core | `npm run bench:engine` |
| Nodes per second, 4 threads | Speed available to a timed search | `npm run bench:engine -- --threads=4 --hash=256` |
| Seconds per review position | How long a game review takes | `npm run bench:review`, with `-- --processes=3` for several positions at once |
| Seconds to first lines and to a play reply | How soon the analysis board and play answer | `npm run bench:requests` |
| Search limit of a review position | How well a review judges a move | The depth or node limit a review runs with; `STOCKFISH_DEPTH=12 npm run bench:review` times another depth |

No speed target is set yet. Set one after SF-04, when we know what the host CPU can really deliver. The target for a review's search limit is chosen in SF-18.

## Current state

- **Production runs Stockfish 19** since SF-08, at `/opt/stockfish/19/stockfish`. It selects its `x86-64-avxvnni` code path on this CPU.
- **Stockfish 16 is still installed** from apt (`/usr/games/stockfish`, a plain SSE2 build). To go back, restore `/etc/chess-coach/env.before-stockfish-19` over `/etc/chess-coach/env` and restart the service.
- **Reviews and puzzle generation search with 1 thread and 16 MB hash**, fixed so their results can be reproduced.
- **The analysis board and play take their threads and hash from `STOCKFISH_THREADS` and `STOCKFISH_HASH_MB`** since SF-09, deployed 2026-12-26 (commit `19743e0`). Production sets 3 threads and 256 MB. To go back, restore `/etc/chess-coach/env.before-stockfish-threads` over `/etc/chess-coach/env` and restart the service.
- **A game review uses one engine process for the whole game** since SF-07 (`createStockfishSession` in `lib/engine/stockfish.ts`). It analyses every position at the depth of `STOCKFISH_DEPTH` (`lib/analysis/orchestrate.ts`).
- **Reviews search at depth 18 in production** since 2026-12-30 (`STOCKFISH_DEPTH=18`, first step of SF-18). Before that they ran at depth 12, the default in `lib/engine/config.ts`, and the reviews saved until then stay at depth 12 until the user runs one again with **Analyze again** (SF-19, deployed 2026-12-30, commit `9ff23df`). To go back, restore `/etc/chess-coach/env.before-review-depth` over `/etc/chess-coach/env` and restart the service. Depth 18 is still below Lichess: a depth 18 search visits 130,000 to 550,000 positions, and Lichess gives every position of a requested analysis 1,000,000. `STOCKFISH_DEPTH` (1–30) is read by reviews, `scripts/check-engine.ts` and `bench:review` only: the analysis board and play search by time, and puzzle generation is fixed at depth 14 by its policy.
- **A review searches three positions at once** since SF-10, deployed 2026-12-30 (commit `0c2cada`): `STOCKFISH_REVIEW_PROCESSES` sets how many, each on its own process with 1 thread and 16 MB, and production sets 3. To go back to one at a time, restore `/etc/chess-coach/env.before-review-processes` over `/etc/chess-coach/env` and restart the service.
- **The analysis board and play search on a process kept running between requests** since SF-11 (`createWarmStockfish`). The lines shown on the review board come from the analysis board's route, so they gain too. At most two idle processes are kept, each for 10 minutes after its last search. The first request after that, or after a restart, still waits for the engine to start.
- **Puzzle generation uses one process per game**, like a review.
- **The VM cores are slower than expected.** Stockfish 19 on one thread reaches 264k nodes per second on the VM and 768k on the development Mac (Apple M3). All four VM cores give the same speed. The host's board holds the CPU at 800 MHz with a throttle signal (PROCHOT), where a performance core could reach 4.8–4.9 GHz. Why the board does that is not yet known; the power adapter is the main suspect (SF-04). Efficiency cores, the CPU governor, turbo being off, other VMs, heat and the configured power limits are ruled out.

### Machines

| | Production VM | Proxmox host | Development Mac |
|---|---|---|---|
| CPU | 4 cores, type `host` since 2026-12-25, pinned to host CPUs 0, 2, 4 and 6 (VM 103) | Dell OptiPlex Micro 7010, Intel i7-13700T: 8 performance cores (CPUs 0–15, two per core) + 8 efficiency cores (CPUs 16–23); governor `performance` | Apple M3: 4 performance + 4 efficiency cores |
| Memory | 6 GB, about 5 GB free | — | — |
| System | Ubuntu 24.04.5, kernel 6.8 | Proxmox VE 9.3.1, kernel 7.0.14 | macOS |
| Stockfish | 19 (active), 16 (installed) | — | 19 (Homebrew) |
| Transparent huge pages | `madvise` | not checked | — |

## Measurement log

Add a row after every change. Positions and timing are those of `scripts/bench-engine.ts`: opening, middlegame and endgame, 3 seconds each, average nodes per second.

| Date | Machine and setup | 1 thread, 16 MB | 4 threads, 256 MB |
|---|---|---|---|
| 2026-12-25 | Mac, Stockfish 19 | 768k | 3,506k |
| 2026-12-25 | VM, CPU type `kvm64`, Stockfish 16 | 166k | 787k |
| 2026-12-25 | VM, CPU type `host`, Stockfish 16 | 167k | 735k |
| 2026-12-25 | VM, CPU type `host`, Stockfish 19 | 264k | 1,012k |
| 2026-12-26 | VM, CPU type `host`, Stockfish 16, after SF-07 (first run of the script on the VM) | 167k | not run |
| 2026-12-26 | VM, CPU type `host`, Stockfish 19, active after SF-08 | 260k | 998k |

Time for one review position (new process, 1 thread, 16 MB, depth 12):

| Date | Machine and setup | Engine start-up | Start-up plus search |
|---|---|---|---|
| 2026-12-25 | VM, Stockfish 16 | 0.62 s | 0.7–1.0 s |
| 2026-12-25 | VM, Stockfish 19 | 1.55 s | 1.55–1.67 s |
| 2026-12-25 | Mac, Stockfish 19 | 0.15–0.4 s | 0.19–0.42 s |

Node counts of Stockfish 16 and 19 are not directly comparable: 19 uses a larger network, so each node costs more and is judged better.

Game review, `npm run bench:review`: 33 positions of one fixed game at depth 12, seconds per position. Both columns returned identical moves, scores and lines in every run.

| Date | Machine and setup | Process per position | One process (SF-07) |
|---|---|---|---|
| 2026-12-26 | Mac, Stockfish 19 | 0.194–0.208 s | 0.038 s |
| 2026-12-26 | VM, Stockfish 16 (two runs, the second after deploying SF-07) | 0.787–0.797 s | 0.181 s |
| 2026-12-26 | VM, Stockfish 19 (three runs, the last with 19 active) | 1.652–1.672 s | 0.160–0.163 s |

Game review with several processes (SF-10), `npm run bench:review -- --processes=N`: the same 33 positions at depth 12, seconds for the whole review, which includes starting the processes. Every run returned the same moves, scores and lines as a process per position.

| Date | Machine and setup | One process | 2 processes | 3 processes | 4 processes | 8 processes |
|---|---|---|---|---|---|---|
| 2026-12-26 | Mac, Stockfish 19 (one run each) | 1.26–1.31 s | 0.75 s | 0.57 s | 0.50 s | 0.49 s |
| 2026-12-26 | VM, Stockfish 19 (one run each) | 5.28–5.43 s | not run | 2.98 s | 2.98 s | not run |
| 2026-12-30 | VM, Stockfish 19, after deploying SF-10 (one run) | 5.41 s | not run | 3.23 s | not run | not run |

The same on the VM with a temporary script, 3 runs each (one-off measurement, 2026-12-26). The 99 positions are the game's 33 three times over, about the length of a 50-move game.

| Positions | One process | 2 processes | 3 processes | 4 processes |
|---|---|---|---|---|
| 33 | 5.11–5.44 s | 3.47–3.60 s | 3.08–3.14 s | 2.92–3.13 s |
| 99 | 12.41–12.98 s | 7.35–8.20 s | 6.03–6.78 s | 5.53–5.81 s |

So on the VM three processes finish a review 1.7 to 2 times as fast as one, and four 1.7 to 2.2 times. The gain is well below the number of processes: every review still waits about 1.5 s for Stockfish 19 to start (SF-13), and the searches themselves speed up by less than the number of processes. Why is not measured.

### Review depth compared

What a game review searches per position, here and on the two sites (looked up 2026-12-30):

| | Engine | Limit per position | Source |
|---|---|---|---|
| This app | Stockfish 19, 1 thread, 16 MB | depth 18 since 2026-12-30, depth 12 before | `STOCKFISH_DEPTH` in production; 12 is the default in `lib/engine/config.ts` |
| Lichess, analysis a user requests | Stockfish with NNUE | 1,000,000 nodes, no depth limit | Lichess source: `manualRequest` in `modules/fishnet/src/main/Work.scala` of `lila`; the `fishnet` client sends `go nodes` |
| Lichess, official broadcasts | the same | 5,000,000 nodes | the same file |
| Chess.com Game Review | Stockfish 18 with NNUE, on their servers | not published | Chess.com support names the engine and says Diamond members get "Deep" and "Maximum". A staff member wrote on the forum in 2023 that the review is limited by nodes. A member's forum post gives Fast 18, Standard 22, Deep 24 and Maximum 26 as depths: not confirmed. |

What those limits mean for Stockfish 19 with 1 thread and 16 MB on the Mac. One-off measurement on 2026-12-30, one run each, on three positions made up for it (a middlegame, a middlegame with one side winning, a rook endgame), each search on a new process:

| Limit | Nodes searched | Depth reached | Search time |
|---|---|---|---|
| depth 12 (until 2026-12-30) | 2,900–20,100 | 12 | 0.005–0.037 s |
| depth 18 | 134,000–548,000 | 18 | 0.13–1.1 s |
| 1,000,000 nodes | 1,000,000 | 21 in both middlegames, 35 in the endgame | 1.05–1.97 s |

So Lichess searches 50 to 340 times as many positions per move as we did at depth 12, and 2 to 7 times as many as at depth 18.

Game review at depth 18, `STOCKFISH_DEPTH=18 npm run bench:review`: the same 33 positions as above, on 2026-12-30: one run each on the Mac, and two on the VM with one process, the second after deploying SF-10. Every run returned the same moves, scores and lines as a process per position at that depth.

| Machine and setup | One process, depth 12 (from above) | One process, depth 18 | 3 processes, depth 18 |
|---|---|---|---|
| Mac, Stockfish 19 | 0.038 s per position | 0.493 s per position, 16.3 s for the game | 0.181 s per position, 6.0 s for the game |
| VM, Stockfish 19 | 0.160–0.164 s per position | 1.393–1.410 s per position, 46.0–46.5 s for the game | 0.528 s per position, 17.4 s for the game (one run) |

So with one process depth 18 costs 8.5 times the review time on the VM and 13 times on the Mac. On both machines three processes finish the depth 18 review 2.7 times as fast as one, closer to 3 than at depth 12 (1.7 times on the VM), where engine start-up is a larger share. With three processes the game takes 17.4 s at depth 18 on the VM against 3.2 s at depth 12, which is 5.4 times as long.

A longer game, 88 positions (Kasparov against Topalov, Wijk aan Zee 1999, 44 moves), timed with a temporary script on 2026-12-30, one run each. Seconds for the engine work of the whole review; at each depth all runs returned the same results.

| Machine and setup | 3 processes, depth 12 | One process, depth 18 | 3 processes, depth 18 |
|---|---|---|---|
| Mac, Stockfish 19 | not run | 66.1 s | 25.5 s |
| VM, Stockfish 19 | 7.0 s | 163.5 s | 57.8 s |

So with production's three processes this game takes 58 s at depth 18 instead of 7 s, about 8 times as long. With one process on the VM a single depth 18 search took 1.69 s at the median and 5.36 s at the longest, far below the 30 s a search is allowed (`STOCKFISH_TIMEOUT_MS`). Its positions are harder than those of the 33-position game: 1.86 s per position against 1.41 s.

Estimate from these numbers, not measured: at 1,000,000 nodes a position takes about 3.8 s on the VM (260k nodes per second), so a 50-move game (about 100 positions) takes about 6.5 minutes with one process and 2.5 to 3 with three. Solving SF-04 would shorten all of these.

Requests, `npm run bench:requests`: time until the analysis board has its first lines (3 lines, 1 second search) and until play replies (easy, 0.25 second search), 3 runs each.

| Date | Machine and setup | First lines, new process | First lines, kept process (SF-11) | Play reply, new process | Play reply, kept process (SF-11) |
|---|---|---|---|---|---|
| 2026-12-26 | Mac, Stockfish 19 | 0.12–0.40 s | under 0.005 s | 0.38 s | 0.26 s |
| 2026-12-26 | VM, Stockfish 16, after deploying SF-11 | 0.598–0.648 s | 0.007–0.008 s | 0.898–0.910 s | 0.268–0.270 s |
| 2026-12-26 | VM, Stockfish 19, active after SF-08 | 1.544–1.582 s | 0.018–0.019 s | 1.801–1.830 s | 0.272–0.277 s |
| 2026-12-26 | Mac, Stockfish 19, after SF-09, kept process with 1 thread and 16 MB | 0.134–0.138 s | 0.004 s | 0.412–0.426 s | 0.255–0.256 s |
| 2026-12-26 | Mac, Stockfish 19, after SF-09, kept process with 4 threads and 256 MB | 0.133–0.137 s | 0.007–0.008 s | 0.389–0.412 s | 0.257–0.258 s |
| 2026-12-26 | Mac, Stockfish 19, after SF-09, kept process with 4 threads and 64 MB | 0.135–0.143 s | 0.005 s | 0.415–0.417 s | 0.255–0.257 s |
| 2026-12-26 | VM, Stockfish 19, after deploying SF-09, kept process with 1 thread and 16 MB | 1.539–1.580 s | 0.018–0.021 s | 1.796–1.948 s | 0.276–0.281 s |
| 2026-12-26 | VM, Stockfish 19, after deploying SF-09, kept process with 4 threads and 16 MB | 1.538–1.579 s | 0.019–0.020 s | 1.786–1.818 s | 0.276–0.279 s |
| 2026-12-26 | VM, Stockfish 19, after deploying SF-09, kept process with 4 threads and 64 MB | 1.537–1.571 s | 0.022–0.024 s | 1.790–1.858 s | 0.276–0.293 s |
| 2026-12-26 | VM, Stockfish 19, after deploying SF-09, kept process with 4 threads and 256 MB | 1.538–1.587 s | 0.037–0.040 s | 1.796–1.892 s | 0.290–0.294 s |
| 2026-12-26 | VM, Stockfish 19, production settings since SF-09: kept process with 3 threads and 256 MB | 1.534–1.640 s | 0.044–0.045 s | 1.810–1.887 s | 0.297–0.302 s |

In the 1 second search on the VM, Stockfish 16 reached depth 12 and Stockfish 19 depth 14 (one-off measurement, 2026-12-26).

In the 1 second search with 3 lines on the Mac, Stockfish 19 reached depth 16 with 1 thread and 16 MB and depth 18 with 4 threads and 256 MB, in 3 runs each; the engine used 4.2 s and 16.3 s of CPU time over four such searches (one-off measurement, 2026-12-26).

More threads on the VM, with the host still throttled (SF-04). One-off measurements on 2026-12-26 with the kept process and 3 lines; the opening is the position after 1. e4 e5 2. Nf3 Nc6 and the middlegame is the one of `scripts/bench-engine.ts`. Searches with several threads vary from run to run.

| Threads and hash | Depth after 1 s (opening, 2 runs) | Depth after 3 s (opening, 2 runs) | Seconds to depth 17, opening (3 runs) | Seconds to depth 17, middlegame (3 runs) |
|---|---|---|---|---|
| 1 thread, 16 MB | 14, 14 | 17, 17 | 4.92–4.93 | 3.63 |
| 2 threads, 128 MB | not run | not run | 3.27–3.85 | 2.48–4.92 |
| 3 threads, 256 MB | not run | not run | 2.08–3.73 | 2.61–5.17 |
| 4 threads, 16 MB | 13, 14 | 18, 19 | not run | not run |
| 4 threads, 64 MB | 14, 14 | 18, 17 | 2.19–2.93 | 4.38–7.27 |
| 4 threads, 256 MB | 14, 15 | 18, 18 | 2.37–3.00 (6 runs) | 3.44–6.71 (6 runs) |

So four threads search 3.8 times the nodes, but the depth shown is about the same after 1 s and one higher after 3 s (two in one run), and only the opening position reaches a given depth sooner (about twice as fast); the middlegame does not.

Where Stockfish 19's start-up goes on the VM (2026-12-26, `strace`): it takes 1.5 s even when the only command is `quit`. About 1.0 s passes inside the process before it opens its first file, and about 0.34 s goes to filling a 115 MB in-memory copy of the network. With another Stockfish 19 process alive, start-up drops to 1.13–1.16 s. Stockfish 16 starts in 0.58 s.

## Tasks

Status is one of TODO, IN PROGRESS, BLOCKED or DONE. Change one thing at a time and rerun the benchmark before and after, so each gain can be attributed.

### Done

| ID | Task | Result |
|---|---|---|
| SF-01 | Benchmark script `scripts/bench-engine.ts` and `npm run bench:engine` | Written and run on the Mac. On the VM since 2026-12-26, where it repeats the earlier one-off measurement: 167k nodes per second. |
| SF-02 | Set the VM's CPU type to `host` in Proxmox | Done 2026-12-25. The VM now sees AVX2, BMI2 and AVX-VNNI. No gain for Stockfish 16, as expected. |
| SF-03 | Install Stockfish 19 on the VM | Done 2026-12-25 at `/opt/stockfish/19/stockfish`, from the official `sf_19` release (`stockfish-linux-x86-64-universal.tar.gz`). Not active. |
| SF-07 | Keep one engine process alive for a whole game review | Done and deployed 2026-12-26 (commit `7fde89f`). Review on the VM with Stockfish 16: 0.787 s per position before, 0.181 s after (4.3 times as fast), same results. |
| SF-11 | Keep the engine alive on the analysis board and in play between requests | Done and deployed 2026-12-26. On the VM with Stockfish 16, first lines after 0.008–0.009 s instead of 0.609–0.678 s, and an easy play reply after 0.27 s instead of 0.88–0.90 s. Puzzle generation got one process per game in the same change. |
| SF-08 | Switch production to Stockfish 19 | Done 2026-12-26. Review 0.163 s per position (0.181 s with 16); first lines after 0.018–0.019 s (0.007–0.008 s with 16); play reply unchanged at 0.27 s. In a 1 second search 19 reached depth 14, 16 depth 12. |

### Host and VM

| ID | Task | Status | Expected gain |
|---|---|---|---|
| SF-04 | Find out why the VM cores are slow | BLOCKED: the host's board holds the CPU at 800 MHz with a throttle signal; needs a check of the power adapter at the machine | Possibly 2× or more on everything. Estimate. |
| SF-05 | Give the VM more cores (for example 8, pinned to performance cores) | TODO, after SF-04 | More threads for timed searches and more parallel review positions |
| SF-06 | Try huge pages for the VM's memory | TODO, low priority | A few percent with a large hash. Estimate. |

SF-04, checked on the Proxmox host on 2026-12-26 (VM 103):

- The VM is pinned to host CPUs 0, 2, 4 and 6: four different performance cores, one thread of each. It is not on efficiency cores.
- The governor is `performance`.
- Every host CPU read 800 MHz with no benchmark running.
- Turbo is on (`no_turbo` is 0) and the allowed maximum of a performance core is 4.9 GHz.
- A performance core the VM does not use (CPU 8) still read 800 MHz after 10 s of a busy loop. 800 MHz is the lowest clock, so the host is held down by something other than these settings.
- VM 103 is the only running VM (VM 100 is stopped), so no other VM competes for the cores.

The VM's speed, about a third of the Mac's, is higher than a constant 800 MHz would suggest, so the clock may not sit at the floor all the time. Estimate.

Third check, same day: the host is a Dell OptiPlex Micro 7010. The package temperature was 51 °C, all thermal throttle counters were 0, the power limits are 35 W long-term and 106 W short-term, and the kernel log has no throttling messages. Heat and the configured power limits are ruled out.

Fourth check, same day (`linux-cpupower` was installed on the host for `turbostat`):

- `turbostat --cpu 8` around a 10 s busy loop: the core was 99.75% busy at 800 MHz and the whole CPU drew 8.4 W, far below the 35 W limit.
- Registers `0x19c` and `0x1b1` read `0x8836000c` and `0x8831000c`: the PROCHOT throttle signal is active (bit 2) while the CPU's own over-temperature bits (0 and 1) are clear, at about 50 °C.
- Register `0x1fc` read `0x2c005f`: bit 0 is set, so the CPU obeys a PROCHOT signal that comes from the board.

Finding: the board tells the CPU to throttle and the CPU drops to its lowest clock. It is not heat, not a power limit and not a Linux or Proxmox setting. Why the board does it is not yet known.

Still needed, at the machine:

- The power adapter: is it an original Dell one, and does the wattage on its label match Dell's specification for this model? Dell machines throttle like this when the adapter is too weak or not recognised.
- With a screen attached: does the machine show an adapter warning when it powers on?
- If the adapter is right: reseat the plug, try another Dell adapter, update the BIOS.

Not a fix: clearing bit 0 of `0x1fc` makes the CPU ignore the signal until the next restart. With an adapter that is too weak the machine could then draw more than the adapter supplies and switch off. Decide only once the adapter's wattage is known.

After the cause is fixed, rerun all benchmarks, add a row to the measurement log and set the target.

### Application

| ID | Task | Status | Expected gain |
|---|---|---|---|
| SF-09 | Make threads and hash configurable per use | DONE: deployed 2026-12-26 (commit `19743e0`); production runs 3 threads and 256 MB. Measure again after SF-04. | Analysis board and play: 3.8× the nodes per second with 4 threads, measured. In depth that is about one more after 3 s and none after 1 s on the throttled VM (see the measurement log). |
| SF-10 | Analyse several review positions at once | DONE: deployed 2026-12-30 (commit `0c2cada`); production runs 3 processes | Measured on the VM: a review finishes 1.7 to 2 times as fast with 3 processes and 1.7 to 2.2 times with 4, with the same results (see the measurement log). |
| SF-12 | Limit total engine threads across users | DONE: deployed with SF-09 on 2026-12-26 | No speed gain; stops two users from halving each other's speed unpredictably |

Notes per task:

- **SF-07.** `createUciSession` in `lib/engine/uci.ts` keeps one process and sends `ucinewgame` before every position. That clears the hash table, which is why the results equal those of isolated processes. `analyzeGame` closes the session when the review ends or fails. `createUciEngine` still gives one process per call and shares the same process code.
- **SF-08.** Waited for SF-11, because a request that starts its own process answers about 0.9 s later with Stockfish 19 (first lines after 1.55 s instead of 0.60 s). That cost remains for the first request after 10 idle minutes or a restart, for Maia's replies (not affected, different engine) and for `scripts/import-tactics-for-champions.ts`. Stockfish 19 exits on a position where the king can be captured or with too many pieces; the app reports that as an ordinary engine failure, a kept process is replaced, and the analysis route rejects such positions before the engine sees them. Before the switch the request benchmark ran with Stockfish 19 under the service's sandbox settings (`systemd-run` with `PrivateTmp`, `ProtectSystem=full`, `ProtectHome=read-only`). `deploy/01-server-setup.sh` now installs Stockfish 19 from the official `sf_19` release with a SHA-256 check and no longer installs the apt package; the install step was run in a temporary folder on the VM and produced a binary identical to the installed one.
- **SF-11.** `createUciPool` in `lib/engine/uci.ts` lends a running process to each search and takes it back afterwards. Every search still starts with `ucinewgame`, so one request cannot affect the next. Options are sent only when they differ from the process's last search (lines, skill level). A cancelled search gets `stop` and its process stays; a process that does not answer within 1 s, fails or times out is ended and replaced. The pool lives in the server process (`globalThis`), which works because `next start` serves all requests from one process.
- **SF-12.** `lib/position-analysis/capacity.ts` allows only two searches at once across all users and one per user, for the analysis board and play together. The kept processes (`createStockfishPool`) divide `STOCKFISH_THREADS` among the searches running at one time: a search gets an equal share, never more than are free, and at least one. One search alone gets all of them. A second one arriving meanwhile starts with what is free (one thread when none is), and from their next searches on the two have half each. Reviews and puzzle generation are not counted: each adds one thread on top, and with SF-10 a review adds one per process of `STOCKFISH_REVIEW_PROCESSES`. Nothing limits how many reviews run at one time.
- **SF-09.** `STOCKFISH_THREADS` (1–64) and `STOCKFISH_HASH_MB` (1–4096) in the environment set the threads and hash of the analysis board and play, at every difficulty; empty means 1 thread and 16 MB, as before. They are read when the first such search starts, so a change needs a restart. Each kept process has its own hash, and up to two are kept. Reviews, puzzle generation and the scripts that start their own process stay at 1 thread and 16 MB (`SINGLE_THREAD` in `lib/engine/config.ts`), which is also what `lib/analysis/client.ts` records with each analysis. Production is set to 3 threads and 256 MB: 3 leaves one of the VM's 4 cores for the web server and a running review, and the measurements do not separate 3 threads from 4. A larger hash is cleared before every search, which moved the first lines from 0.004 s to 0.007–0.008 s on the Mac and from 0.018–0.021 s to 0.037–0.040 s on the VM at 256 MB. The VM has 4 cores, which the web server and a running review also use. Measure again once SF-04 is solved.
- **SF-10.** `analyzeGame` hands every position of the game to the engine at once and still checks, assesses and saves the moves in order, each as soon as its two positions are done; a failed position ends the review when the loop reaches it, so the moves before it are saved as before. `createUciSession` takes a number of processes: each searches one position at a time, a position that waits goes to the process that comes free first, and a process starts only when a search needs it, so searches made one after another (puzzle generation) still use one. Every search starts with `ucinewgame` on a process with 1 thread and 16 MB, so the results do not depend on the number of processes or on which one searched a position, and the configuration saved with each analysis is unchanged. `STOCKFISH_REVIEW_PROCESSES` (1–16, empty means 1) is read when each review starts; in production a change still needs a restart of the service, which reads its environment file when it starts. Each review starts its own processes: two reviews at one time run twice as many. Puzzle generation is unchanged. Production is set to 3, like `STOCKFISH_THREADS`, which leaves a core for the web server and the database; 4 was not measurably faster on the 33-position game and about 0.8 s faster on 99 positions.

### Review depth

Added 2026-12-30. These tasks raise how deeply a review searches; the speed tasks decide how far that can go.

| ID | Task | Status | Expected gain |
|---|---|---|---|
| SF-16 | Measure how long a review takes on the VM at depth 18 and at 1,000,000 nodes per position, with 1 and 3 processes | IN PROGRESS: depth 18 measured 2026-12-30 on the 33-position game (46 s with one process, 17.4 s with three) and on an 88-position game (164 s and 58 s). Open: 1,000,000 nodes, which needs SF-17. | None by itself; the numbers decide SF-18 |
| SF-17 | Let a review limit each search by nodes (`go nodes N`) instead of depth | TODO | Every position gets the same amount of work, as on Lichess, so the time per position is known in advance and quiet positions and endgames are searched deeper than a fixed depth would |
| SF-18 | Choose the review's search limit and set it in production | IN PROGRESS: first step done 2026-12-30, production runs depth 18. The node limit follows SF-17. | Moves judged on a search like Lichess's (1,000,000 nodes, depth 21 or more) instead of depth 12 |
| SF-19 | Decide what happens to reviews saved at depth 12 | DONE: decided and deployed 2026-12-30 (commit `9ff23df`). They stay as they are, and **Analyze again** runs any of them again. | Old and new reviews judged alike |

Notes per task:

- **SF-16.** Use the 33-position game of `bench:review` and one long game of about 100 positions. Record seconds for the whole review, since that is what the user waits for.
- **SF-17.** The engine settings know depth and move time today (`EngineConfig` in `lib/engine/config.ts`, the `go` line in `lib/engine/stockfish.ts`). Add a node limit there, an environment setting for it, and the limit to the configuration saved with each analysis (`lib/analysis/client.ts`), which records depth and move time now. To check: that a node-limited search with 1 thread returns the same result every run and with any number of processes, as depth-limited ones do; `bench:review` compares only depth-limited runs today and has to compare these too. Puzzle generation keeps its own fixed depth 14.
- **SF-18.** First step, done 2026-12-30 without code: `STOCKFISH_DEPTH=18` in `/etc/chess-coach/env` and a restart. 18 is the depth a forum post gives for Chess.com's fastest review. A review's engine work now takes 17.4 s for the 33-position game and 58 s for the 88-position one, instead of 3.2 s and 7 s. What the user sees meanwhile, read from the code and not tried in the browser: the review page says "Stockfish is analyzing and saving move results.", its button reads "Analyzing…", the page reloads its data every 2 s, and each move shows its result as soon as it is saved, in game order; there is no count of moves done. The request stays open until the review and the coaching end; nothing sits between the browser and the app that would cut it. The five-minute lease of a running review is renewed with every saved move. Nothing limits how many reviews run at one time (see SF-12), and longer reviews make several at once more likely. The thresholds that classify a move (`CLASSIFICATION_POLICY` in `lib/analysis/classify.ts`: 20, 50 and 100 centipawns) were chosen with depth 12 scores; look at a few reviewed games again after the change.
- **SF-19.** The user's decision on 2026-12-30: old reviews stay as they are, and a button lets the user run any review again. Until then a finished review could not be run again, so the 35 games on the server that day keep their depth 12 results (how many of them are reviewed was not counted). **Analyze again** is in **Review options** on a finished review, also on one still waiting for coaching. The page posts `{ "again": true }` to `/api/games/[id]/analyze`; the engine run may then start from a finished review (`claim` in `lib/analysis/repository.ts`), never from one whose coaching is being written. Starting it removes the review's coaching in the same step, because that coaching explains the results being replaced; from there the review continues like a first one: engine results are replaced move by move, then coaching is written again, or the review ends on the engine results when AI coaching is off. A run that fails leaves old and new results mixed and offers **Retry analysis**. Puzzles and notes of the game are not touched. The options also say which depth the saved results have when a new review would search deeper ("searched to depth 12; a new review searches to depth 18"); the saved depth is the deepest search among the game's saved results.

### Engine binary

| ID | Task | Status | Expected gain |
|---|---|---|---|
| SF-13 | Find out why Stockfish 19 takes 1.55 s to start on the VM | TODO, partly measured (see the measurement log) | Matters less now that SF-07 and SF-11 are done: it is paid once per review and once per kept process |
| SF-14 | Compile Stockfish 19 on the VM for its own CPU (`make profile-build ARCH=native`) and compare with the release build | TODO, low priority | A few percent. Estimate. |
| SF-15 | Record `stockfish speedtest` as a second, standard measure | TODO | None; a number comparable with other people's hardware |

### Ideas, not planned

- Reuse stored evaluations for positions already analysed with the same settings. Opening positions repeat across games.
- Start the kept process when the server starts, so the first request after a deploy or a long pause does not wait for the engine.
- Keep the hash table between positions instead of sending `ucinewgame`, on the analysis board (stepping through a line would reach depth faster) or in a review. A position's result would then depend on what was searched before it, and SF-10 would change review results. Not measured.

## Suggested order

Revised 2026-12-30, with review depth first. SF-09, SF-10 and SF-12 are done, and so are SF-19 and the first step of SF-18 (depth 18).

1. SF-17, then the rest of SF-16 and SF-18: node-limited reviews at the limit the measurements allow.
2. SF-04: it may double everything, which is now also what decides how deep a review can go. It needs no code, only a check at the machine.
3. SF-05: more cores, for more review positions at once and for timed searches.
4. The rest, by measured need.

## How to measure

On the Mac:

```
npm run bench:engine
npm run bench:engine -- --threads=4 --hash=256
npm run bench:review
npm run bench:requests
```

`bench:review` times one fixed game both ways, a process per position and one process, and fails if the two disagree. With `-- --processes=3` (or `STOCKFISH_REVIEW_PROCESSES` set) it adds a third run that searches that many positions at once. `bench:requests` times the analysis board's first lines and a play reply, with a new process per request and with a kept one.

On the VM:

```
ssh chess-vm-vpn "sudo -n -iu chess bash -c 'cd /opt/chess-coach/app && set -a && source /etc/chess-coach/env && npm run bench:review && npm run bench:requests'"
```

To time a review at another depth, put for example `STOCKFISH_DEPTH=12` before `npm run bench:review`, on either machine. On the VM `bench:review` runs at production's depth 18 and also with its three processes, because it reads `STOCKFISH_DEPTH` and `STOCKFISH_REVIEW_PROCESSES` from the environment file.

To measure another binary there, for example Stockfish 16, add `STOCKFISH_PATH=/usr/games/stockfish` after the `source` step. To measure the kept process with other threads and hash, add for example `STOCKFISH_THREADS=4 STOCKFISH_HASH_MB=256` there; `bench:requests` prints the values it used.

## Session log

- **2026-12-25.** Wrote the benchmark script and measured the Mac and the VM. Found the VM on CPU type `kvm64` with the SSE2 build of Stockfish 16. CPU type changed to `host`. Installed Stockfish 19 on the VM beside 16. Found that engine start-up dominates review time and that 19 starts slower than 16, so production stays on 16 for now. Found the VM cores about 2.9× slower than the Mac on the same engine; cause open.
- **2026-12-26.** Wrote this plan. Did SF-07: a game review now uses one engine process, 4.3 times as fast on the VM with Stockfish 16 and with identical results. Added `npm run bench:review`. Measured that Stockfish 19 delays every request that starts its own process by about 0.9 s, so SF-08 is on hold until SF-11. Looked into Stockfish 19's start-up (SF-13): the time is spent inside the process, not on commands. Did SF-11: the analysis board and play keep their engine process between requests, which removes that delay for both engine versions; puzzle generation uses one process per game. Added `npm run bench:requests`. SF-07 and SF-11 are deployed. Did SF-08: production runs Stockfish 19. Not checked: a review, an analysis and a game played through the web app on the server; the server checks were the benchmarks, which run the same engine code. SF-04 is still open: the VM's raw speed has not changed. First host output for SF-04: the VM is pinned to four performance cores and the governor is `performance`, so both are ruled out. Second host output: turbo is on and no other VM runs, but a busy performance core reads 800 MHz, the lowest clock. The host itself is being throttled; the cause is open. Third host output: a Dell OptiPlex Micro 7010 at 51 °C with no throttle events and normal power limits, so heat and power limits are ruled out; the power adapter and a throttle signal from outside the CPU are next. Fourth host output: `turbostat` confirms 800 MHz on a fully busy core at 8.4 W, and the CPU's registers show the PROCHOT signal active without the CPU being hot, so the board is throttling the CPU. Installed `linux-cpupower` on the host for this. Next is a check of the power adapter at the machine. SF-04 is set aside for now. Wrote SF-09 and SF-12: the analysis board and play take threads and hash from `STOCKFISH_THREADS` and `STOCKFISH_HASH_MB` and share the threads between concurrent searches. Tested on the Mac (unit tests, and the real engine at 4 threads and 256 MB), then committed and deployed (commit `19743e0`). Measured on the VM with 1 to 4 threads: the kept process answers almost as soon with a larger hash, but more threads gain about one in depth after 3 s and none after 1 s, and help the opening position much more than the middlegame. Then set `STOCKFISH_THREADS=3` and `STOCKFISH_HASH_MB=256` in `/etc/chess-coach/env` (the file from before is `env.before-stockfish-threads`) and restarted the service; it answers and its process has both values. Not checked: the analysis board and play through the web app on the server after this change. Wrote SF-10: a review hands all positions to the engine at once and `STOCKFISH_REVIEW_PROCESSES` sets how many are searched side by side, each on its own process; unset, a review works as before. Unit tests, typecheck and lint pass; the integration tests pass except `auth-migration`, which was failing before. Measured on the Mac and, from a temporary folder, on the VM: with 3 processes a review on the VM takes 3.0–3.1 s instead of 5.1–5.4 s for 33 positions and 6.0–6.8 s instead of 12.4–13.0 s for 99, with identical results. On the Mac a whole review of that game through `analyzeGame`, with the real engine and a stand-in for the database, saved the same 33 assessments in the same order with 1 and with 4 processes (one-off check). Not committed, not deployed, and the production setting is not chosen yet. Not checked: a review through the web app with several processes.
- **2026-12-30.** Compared the depth of our game review with Lichess and Chess.com and made review depth the first aim of this plan. We search every position at depth 12; Lichess gives a requested analysis 1,000,000 nodes per position (from its source code), and Chess.com publishes no number. Measured on the Mac what those limits mean for Stockfish 19: depth 12 is 3,000 to 20,000 nodes, and 1,000,000 nodes reach depth 21 in a middlegame. Timed the benchmark review at depth 18: 1.393 s per position on the VM with one process (0.160–0.163 s at depth 12), and on the Mac 0.493 s with one process and 0.181 s with three. Added the tasks SF-16 to SF-19, the "Review depth compared" tables and a new suggested order. Then, on the user's go-ahead, committed SF-10 (commit `0c2cada`), added `STOCKFISH_REVIEW_PROCESSES=3` to `/etc/chess-coach/env` (the file from before is `env.before-review-processes`) and deployed. The service answers with HTTP 200, runs that commit and has the setting in its environment. `bench:review` on the VM afterwards: 3.23 s with three processes against 5.41 s with one at depth 12, and 17.4 s against 46.5 s at depth 18, with the same results as a process per position. Before the commit: typecheck and lint of the changed files pass; of the unit tests one fails in the full run and passes alone (`learning.test.ts`, a mate search with a time limit, not touched by this change). The integration tests were not run again. Not checked: a review through the web app on the server with three processes. Then, again on the user's go-ahead, did the first step of SF-18. Before it, read from the code what a user sees during a longer review and timed an 88-position game on the VM with a temporary script: 58 s at depth 18 with three processes against 7 s at depth 12, the longest single search 5.4 s. Set `STOCKFISH_DEPTH=18` in `/etc/chess-coach/env` (the file from before is `env.before-review-depth`) and restarted the service, with no engine process running at that moment; it answers with HTTP 200 and has the value in its environment. No code changed in this step. Found for SF-19 that a finished review cannot be run again, so the saved reviews stay at depth 12. Not checked: a review through the web app on the server at depth 18, and the move classifications at the new depth. Then wrote SF-19 as the user decided it: old reviews stay, and **Analyze again** in a finished review's options runs it again. Typecheck, lint, and the unit and component tests pass; the integration tests pass except `auth-migration`, which was failing before; the browser tests of `review.spec.ts` pass, with the review run again there with AI coaching on and off (on the fixture engine, not the real one). In one run of `review.spec.ts` together with `auth.spec.ts` the layout test "review fits desktop and mobile" failed once and passed in two reruns; it opens a game that is not reviewed, which this change does not touch. Then, on the user's go-ahead, committed it (commit `9ff23df`) and deployed: the service runs that commit, answers with HTTP 200 and still has depth 18 and three review processes in its environment. Not checked: **Analyze again** through the web app on the server, and with the real engine anywhere; the engine run it starts is the same code as a first review.
