# Tiltball

A ball-and-paddle arcade game for the desktop browser, played with one or two phones. Slide your
left thumb to move the paddle, tilt the phone to turn it, and tap with your right thumb just as the
ball lands to hit it back.

Without a well-timed tap the ball barely bounces. The three lights in the paddle show how many of
these soft touches it can still take. With none left its outline blinks, and the next one breaks it and
lets the ball through. A timed hit brings all the lights back. Tapping early and missing costs half a
second, so hammering doesn't help.

- **Solo:** keep the ball from falling out of the open bottom for as long as you can.
- **Match:** each player has half of the arena. If the ball falls on your side, the other player
  scores. First to five points wins.
- **Effects:** whoever hit the ball last collects the bubble. Effects on the same thing replace each
  other, such as a long and a short paddle; others can work at the same time.
  - Solid floor: the ball bounces off your floor for five seconds. In a match it protects only your own
    half, and shows your colour.
  - Long paddle: half as long again for ten seconds.
  - Short paddle: half as long for ten seconds. Steer clear of it.
  - Flip: swaps your opponent's left and right for four seconds. Only appears in a match.

  Harmful effects have a red bubble with spikes. Short paddle harms you, flip harms your opponent.

The mode follows from who has joined. Scan the code to enter the lobby, then start alone, or wait for
a second player to scan the same code. Someone who joins during a game waits for the next one.

## Run it

You need Node 22.18 or newer, pnpm, and `openssl` (macOS and most Linux systems include it).

```bash
pnpm install
```

```bash
pnpm dev
```

Open <http://localhost:8080> on the computer and scan the QR code with the phone. Both have to
be on the same network. To try the game without a phone, or to play against one, choose mouse and
keyboard below the code: mouse to move, A and D or the wheel to turn, click to hit, Space to
start, P to pause.

Sound plays on the computer, not on the phones. Browsers keep a page silent until someone clicks it or
presses a key, so click once if the top bar asks for it. M switches sound on and off.

For a faster production build, run `pnpm build` once and then `pnpm start`.

## Set up an iPhone

Safari shares motion data only over trusted HTTPS. The server creates its own certificate in
`.certs/` on first start, and each phone has to trust it once:

1. On the pairing screen, open **First time with this phone?** and scan the second code. Open it
   in Safari and allow the download.
2. Go to Settings → **Profile Downloaded** → Install.
3. Go to Settings → General → About → **Certificate Trust Settings** and switch on
   *Tiltball local development CA*.
4. Scan the main code, turn the phone sideways, allow motion access and calibrate.
   Switch on rotation lock, so that tilting can't flip the screen: the controls stay sideways by
   themselves, with the charging port on the right.

The private key never leaves `.certs/` (ignored by git), and the certificate is valid only for
private network addresses, so it cannot be used to impersonate a website. To undo the setup,
delete the profile under Settings → General → VPN & Device Management.

**Without installing a certificate:** point any HTTPS tunnel at port 8080 and pass its address.
Input then travels through the internet, which adds delay.

```bash
PUBLIC_URL=https://your-tunnel.example.com pnpm dev
```

## Put it on the internet

Deployed, the game opens from one address on any computer or TV, phones can use any network, and iPhones
need no certificate. In return every tap travels through the server, which adds delay. The repository is
set up for [Fly.io](https://fly.io), which needs an account and its `fly` command:

1. In `fly.toml`, change `app` to a name of your own, and `primary_region` to the region nearest to you.
2. Create the app once, using the same name: `fly apps create <name>`
3. Deploy, now and after every change:

```bash
fly deploy --ha=false
```

The game is then at `https://<name>.fly.dev`. With your own domain, set `PUBLIC_URL` under `[env]` in
`fly.toml`, or the QR code keeps pointing to the old address.

Keep `--ha=false`. Games live in the server's memory, and without it Fly.io adds a second machine, so a
phone may not find its screen. `fly scale count 1` removes an extra one. Other hosts work too if they run
the `Dockerfile` as a single instance; set `PUBLIC_URL` there.

Anyone who knows the address can open a game, and there is no rate limit yet.

## Play on a TV

Open the game in the TV's browser, either deployed or at `http://<computer's address>:8080` on the same
network. Press a button on the remote once for sound; everything else works from the phones.

A TV doesn't notice that people are playing on phones, so the page asks it to stay awake: with a wake
lock where the browser has one (HTTPS only), otherwise by playing a silent video behind the game. After
ten minutes without a game or any other activity it may go to sleep. Some TVs, LG's among them, may
ignore both. Then switch off the screensaver in the TV's settings, or connect a laptop.

### If something doesn't work

| Problem | Try |
| --- | --- |
| The page doesn't load on the phone | Allow incoming connections for Node in the computer's firewall. Guest Wi-Fi often blocks devices from reaching each other. |
| The address in the QR code is wrong | `LAN_IP=192.168.1.20 pnpm dev` |
| Safari warns about the certificate | Step 3 above is separate from installing the profile and easy to miss. |
| Motion access was refused | Close Safari completely, then scan again. Or choose to play with touch only. |
| The controls are upside down | With rotation lock on, hold the phone with the charging port on the right. |
| The TV's screensaver starts during a game | See [Play on a TV](#play-on-a-tv). |
| A port is taken | `PORT=9000 HTTPS_PORT=9443 pnpm dev` |

### Checks that need a real phone

The iOS Simulator has no motion sensor, so verify these by hand after changing input code:

- Raising the right side turns the paddle counterclockwise, in both landscape directions and with
  rotation lock on.
- With rotation lock off, tilting until the browser flips doesn't stop the game or jolt the paddle.
- With rotation lock on, Safari's address bar and the swipe to leave the app stay out of the thumb's way.
- Tilting the phone towards or away from you does not turn the paddle.
- The paddle is steady while the phone is held still, and follows quick tilts without lag.
- Moving, tilting and hitting work at the same time.
- Tapping when the ball visibly lands counts as a hit. If taps feel late, raise `swing.lateSeconds`.
- Locking a phone pauses the game, and unlocking it reconnects.
- On a TV with the shortest screensaver delay, a game played without touching the remote isn't interrupted.
- With two phones, each one controls only its own paddle, and input stays smooth on both.

## How it fits together

```
phone ──input──▶ server (relay) ──▶ desktop: engine → renderer, HUD
phone ◀──state── server (relay) ◀── desktop
```

| Path | Purpose |
| --- | --- |
| `apps/game` | Desktop app. `GameHost` runs the loop and connects engine, network and renderer. A `Seat` tracks each player's phone. |
| `apps/controller` | Phone app: touch, tilt, calibration, input sending. |
| `apps/server` | Sessions, message relay, HTTPS certificates. Serves both apps. Holds no game state. |
| `packages/game-engine` | Rules and physics. No DOM, rendering, network or clock. |
| `packages/protocol` | Message types, and validation of everything clients send. |
| `packages/client` | Browser code both apps share: reconnecting socket, keeping the screen awake, small store. |
| `packages/config` | All constants. |

- **The desktop decides everything.** The phone sends input only, as running totals with sequence
  numbers. A late or lost message therefore never loses movement or makes the paddle jump.
- **A seat belongs to a phone, not to a connection.** A phone that drops out gets its seat back when it
  returns. In the lobby, an abandoned seat opens up again after eight seconds.
- **Physics runs at a fixed 240 steps per second**, independent of the frame rate. The ball is
  swept through the paddle's moving frame, so neither can pass through the other.
- **React never sees a physics step.** PixiJS draws from engine state; React gets a snapshot about
  ten times a second.

## Tuning

Constants are in `packages/config/src/game.ts` (physics, effects) and `controller.ts` (touch, tilt).
The engine reads them live, so you can also experiment in the browser console while playing:

```js
tiltball.config.ball.gravity = 400
tiltball.config.swing.earlySeconds = 0.25
```

Players can change move speed, tilt strength and the steepest paddle angle on the phone.

Timing is under `swing`: how early and how late a tap may be, what a miss costs, and how many soft
touches the paddle holds. `timedHit` and `softHit` describe how the ball leaves the paddle with and
without a tap.

Three values shape the game beyond the basics. Set the first two to 0 to switch them off:

- `ball.gravity`: a gentle pull downwards, so the ball never drifts sideways forever.
- `contact.crown`: the paddle acts slightly convex, so a motionless paddle can't juggle the ball forever.
- `antiStall`: a ball trapped against a wall slips through the paddle after a moment.

## Extending

**Another effect:** add its name to `EffectKind` in `types.ts` and its rules to `EFFECTS` in
`effects.ts`, both in the engine: how long it lasts, whether it is harmful or an attack on the opponent,
and what it `changes`. Effects that change the same thing replace each other. The engine then spawns it,
hands it to whoever hit the ball last, or to their opponent if it is an attack, and counts it down. Make
it do something by checking the player's `effects` where it matters, as `#stepBall` does for the solid
floor and `paddleLength` for the paddle. The bubble's icon is under `EFFECT_ICONS` in `Renderer.ts`, and
the name on the phone under `EFFECTS` in `PlayScreen.tsx`.

Ideas for more are in [IDEAS.md](IDEAS.md).

**Sounds:** they are generated in `apps/game/src/audio/synth.ts`, without audio files. `SoundEffects.ts`
decides which game event plays what, and loudness is in `packages/config/src/sound.ts`.

**Match rules:** points to win and the break between points are under `versus` in the game config. What
happens when the ball is lost is decided in one place, `#loseBall` in `engine.ts`.

**More than two players:** add them to `PLAYERS` in `packages/config/src/players.ts`. The server then
offers more seats, and the engine splits the arena evenly. The lobby texts, scores and messages to the
phone still assume a single rival.

## Tests

```bash
pnpm check
```

This runs the type checks, the tests and the build. `pnpm test:watch` reruns tests as you edit.
