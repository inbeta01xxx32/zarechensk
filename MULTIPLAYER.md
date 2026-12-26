# Peer-to-peer multiplayer

No game server, no relay, no matchmaking service. Two browsers talk directly over WebRTC data
channels. The host runs the simulation; the clients fly their own bodies and render everything else
from the host's snapshots.

## Playing

1. Main menu → **MULTIPLAYER · P2P**.
2. **Same machine / same browser** — one player presses **HOST ROOM** (a four-letter room code appears),
   the other types that code and presses **JOIN ROOM**. The two tabs find each other over a
   `BroadcastChannel`; the WebRTC offer, answer and ICE all happen automatically.
3. **Two machines on the same LAN** — leave **STUN (INTERNET)** off, press **CREATE HOST CODE**, and
   send the blob to the other player. They paste it into the joiner box, press **ANSWER CODE**, and send
   the shorter blob back; the host pastes it and presses **CONNECT**. ICE uses host candidates only, so
   the traffic never leaves your network.
4. **Different networks** — same paste-code flow with **STUN (INTERNET)** on. STUN is only used to
   discover a path; the game data still goes peer to peer.
5. The host presses **START BATTLE**. Every client receives the same battle configuration and builds the
   same world (the map is generated from fixed seeds, so both sides agree on the terrain, roads and
   buildings).

## How it works

| piece | file | notes |
| --- | --- | --- |
| wire format | `src/net/proto.ts` | JSON messages, flat numeric record streams, quantised to 1 cm / 0.01 rad |
| snapshot packing | `src/net/snap.ts` | soldiers 10 fields, hulls 10, players 10; remote bodies excluded from the soldier stream |
| jitter buffer & clock | `src/net/interp.ts` | renders a fixed delay behind the host; interpolates between the two bracketing snapshots; bounded extrapolation if the buffer runs dry |
| reconciliation | `src/net/sync.ts` | creates/retires local objects as the host's streams change; pose tracks for peer inputs |
| transport | `src/net/link.ts` | WebRTC data channel, manual SDP codes, BroadcastChannel room pairing, ping/RTT, backpressure guard |
| session | `src/net/net.ts` | host snapshot loop at 15 Hz, client inputs at 20 Hz, avatars, events |

Authority model:

* **Host** owns men, hulls, damage, ordnance, victories. It broadcasts snapshots at 15 Hz.
* **Client** sends its own body at 20 Hz. The host renders it as a full soldier in the world, so the AI
  sees it, shoots at it and can kill it; the resulting health comes back in the snapshot.
* **Client rounds** are resolved locally for feel and reported to the host as `hit` events, which the
  host applies to the entity it owns. Deaths always come back from the host.
* **Ordnance**: any player can call a strike. A client's request goes to the host, which launches it,
  broadcasts the launch (so every client flies a ghost copy) and broadcasts the detonation.
* Ghost copies never damage anything: on a client, missiles and bombers are scenery. The host owns every
  crater.

Tuning constants live at the top of `proto.ts`: `SNAP_HZ` (15), `INPUT_HZ` (20), and the interpolation
window (`INTERP_MIN..INTERP_MAX`, 55–260 ms, derived from the measured round trip).

## Testing

```bash
npm run test:net
```

This bundles the real modules (`src/net/index.ts`) and runs them headless: wire round trips, snapshot
packing, jitter-buffer smoothness under ±25 ms arrival jitter, starvation extrapolation, out-of-order
arrival, clock-offset estimation, reconciler lifecycle, pose-track interpolation, the full WebRTC
handshake against a mock peer connection (with latency and 10 % loss), BroadcastChannel room pairing, and
a full match simulation where the genuine `Net` object streams a 13-body battlefield to a client and the
client's replicated men are checked against the host's to within the interpolation window.

## Known limits (deliberately out of scope for this pass)

* AI gunfire is simulated on the host and is not replicated as individual shots, so a client does not hear
  distant AI rifle reports.
* Corpses, wrecks and structural damage are cosmetic per-peer; only living men and hulls are streamed.
* One host supports a handful of clients (snapshots go to every peer at 15 Hz); there is no interest
  management yet.
