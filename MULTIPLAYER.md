# Peer-to-peer multiplayer

No game server, no relay, no matchmaking service. Two browsers talk directly over WebRTC data
channels. The host runs the simulation; the clients fly their own bodies and render everything else
from the host's snapshots.

## Playing

1. Main menu → **MULTIPLAYER · P2P**.
2. **One player presses HOST A GAME.** A four-letter room code appears. Nothing else to configure.
3. **The other player types that code and presses JOIN** — in the same browser, in another tab or
   window. The two tabs find each other, and the WebRTC offer, answer and ICE all happen automatically.
   (Two different computers or phones cannot see each other's tabs, so they are the ADVANCED path.)
4. Testing alone: press **OPEN A SECOND PLAYER**. It opens a second window already pointed at the room,
   so it joins by itself. Both windows render the battle, so expect roughly half the frame rate of one.
5. The host presses **START BATTLE** on the host panel. Every client receives the same battle
   configuration and builds the same world (the map is generated from fixed seeds, so both sides agree
   on the terrain, roads and buildings).

**ADVANCED · two machines, paste codes, STUN** is the fallback, and it is collapsed for a reason:

* **Two machines without a shared room code** — press **CREATE HOST CODE**, send the blob over any chat
  app, the other player pastes it into **ANSWER CODE** and sends the shorter blob back; the host pastes
  it under **CONNECT**.
* **STUN** is only for players who are not on your network. It discovers a path; nothing is relayed.

## How it works

| piece | file | notes |
| --- | --- | --- |
| wire format | `src/net/proto.ts` | JSON messages, flat numeric record streams, quantised to 1 cm / 0.01 rad |
| snapshot packing | `src/net/snap.ts` | soldiers 10 fields, hulls 10, players 10; remote bodies excluded from the soldier stream |
| jitter buffer & clock | `src/net/interp.ts` | renders an adaptive delay behind the host; interpolates between the two bracketing snapshots; bounded extrapolation if the buffer runs dry; `resync()` when it falls far behind |
| reconciliation | `src/net/sync.ts` | creates/retires local objects as the host's streams change; pose tracks for peer inputs |
| transport | `src/net/link.ts` | WebRTC data channel, manual SDP codes, BroadcastChannel room pairing, ping/RTT, backpressure guard |
| session | `src/net/net.ts` | host snapshot loop at 20 Hz, client inputs at 25 Hz, wall-clock sampling, avatars, events |

Authority model:

* **Host** owns men, hulls, damage, ordnance, victories. It broadcasts snapshots at 20 Hz.
* **Client** sends its own body at 25 Hz. The host renders it as a full soldier in the world, so the AI
  sees it, shoots at it and can kill it; the resulting health comes back in the snapshot.
* **Client rounds** are resolved locally for feel and reported to the host as `hit` events, which the
  host applies to the entity it owns. Deaths always come back from the host.
* **Ordnance**: any player can call a strike. A client's request goes to the host, which launches it,
  broadcasts the launch (so every client flies a ghost copy) and broadcasts the detonation.
* Ghost copies never damage anything: on a client, missiles and bombers are scenery. The host owns every
  crater.

### Smoothness

The two things that make a peer-to-peer session feel laggy are a render clock that drifts behind the host
and an interpolation delay that is shorter than the snapshot interval. Both are handled here:

* **Wall-clock time everywhere.** The client samples snapshots against `performance.now()`, never against
  an accumulated, clamped frame delta, so a hitch or a dropped frame cannot make it fall permanently
  behind. If it does end up more than 0.7 s behind the newest snapshot, `Interp.resync()` snaps the render
  window forward.
* **Adaptive delay.** `delay = clamp(max(gap · 1.35, rtt/2 + 0.03), 55 ms, 250 ms)` where `gap` is the
  measured snapshot interval. The floor is above one snapshot interval, so the buffer never runs dry
  between packets — that starvation is exactly the once-a-second stutter that used to show up.
* **Rate.** Snapshots at 20 Hz, client inputs at 25 Hz. Packing and unpacking a full battlefield measures
  0.06 ms/frame at 48 entities and 0.21 ms/frame at 330 (`npm run bench:net`), so replication is never the
  frame cost.
* **Clients run lighter.** A client that joins on `ultra` or `high` is switched to `medium` with dynamic
  resolution, and says so in the feed. Geometry, simulation and hit registration are unchanged; only
  shadow, particle and post-process budgets drop.

Tuning constants live at the top of `proto.ts`: `SNAP_HZ` (20), `INPUT_HZ` (25), and the interpolation
window (`INTERP_MIN..INTERP_MAX`, 55–250 ms, derived above).

### Is it my frame rate or the link?

The bottom-right tag shows **FPS · frame ms** in every mode. In multiplayer the network pill next to it
shows the same **FPS**, the **round-trip in ms**, and how far behind the host the world you are looking at
is. Read it like this:

| what you see | what it means | what to do |
| --- | --- | --- |
| low FPS, high frame ms, ping fine | the renderer, not the network | lower QUALITY, keep DYNAMIC RESOLUTION on |
| high FPS, ping high, "MS BEHIND" growing | the link | check Wi-Fi; on two tabs one machine see below |
| both fine, occasional jump | a hitch while a wave spawns | it settles; the resync covers the rest |

If the FPS side is the problem, `PERFORMANCE.md` lists what the renderer costs and what to switch off.

**Two windows on one machine share one GPU.** Each tab renders the whole battle, so both run at roughly
half the frame rate of a single tab. That is the most common cause of "it lags a lot" when testing alone.
Play the second player from another device for the real experience.

## Testing

```bash
npm run test:net
```

This bundles the real modules (`src/net/index.ts`) and runs them headless: wire round trips, snapshot
packing, jitter-buffer smoothness under ±25 ms arrival jitter, the guarantee that 60 fps sampling of a 20 Hz
stream never runs dry, adaptive-delay bounds, resync after a stall, starvation extrapolation, out-of-order
arrival, clock-offset estimation, reconciler lifecycle, pose-track interpolation, the full WebRTC
handshake against a mock peer connection (with latency and 10 % loss), BroadcastChannel room pairing, and
a full match simulation where the genuine `Net` object streams a 13-body battlefield to a client and the
client's replicated men are checked against the host's to within the interpolation window.

## Known limits (deliberately out of scope for this pass)

* AI gunfire is simulated on the host and is not replicated as individual shots, so a client does not hear
  distant AI rifle reports.
* Corpses, wrecks and structural damage are cosmetic per-peer; only living men and hulls are streamed.
* One host supports a handful of clients (snapshots go to every peer at 20 Hz); there is no interest
  management yet.
