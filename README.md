# VIBESKRTCH

Run all commands from the repository root. Install dependencies with `npm install` when setting up a new checkout.

## Development server

To start a local development server, run:

```bash
npm start
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

To test from an iPhone or another device on the same network:

```bash
npm start -- --host 0.0.0.0 --port 4200
```

Open `http://<your-computer-local-ip>:4200` on the device.

### AudioWorklet and Key Lock

On HTTPS and localhost the transport (including scratching, loops and motor ramps)
runs in a standalone AudioWorklet. Key Lock uses SoundTouchJS WSOLA rather than the
old grain-overlap implementation. Source PCM is transferred once per loaded track;
transport commands and small position snapshots are sent through MessagePort.

`npm start` and `npm run build` automatically bundle the processor into
`public/audio/vinyl-processor.js`. After editing `src/audio`, run `npm run audio:build`
and reload the page to register the updated processor. Production service-worker
caching includes the worklet. No CDN is used for audio code.

An iPhone/iPad visiting a plain `http://192.168...` address is **not** a secure context.
It uses the vinyl-only fallback and displays a Key Lock warning. To test Key Lock
on a physical device, use the HTTPS deployment, or a development HTTPS certificate
trusted by that device and covering the computer's hostname/IP:

```bash
npm start -- --host 0.0.0.0 --port 4200 --ssl --ssl-cert /path/to/trusted-cert.pem --ssl-key /path/to/trusted-key.pem
```

Do not treat bypassing a certificate warning as a trusted HTTPS setup.

Key Lock is applied to regular playback at 25%-250% speed, including reverse and
pitch bend. Scratching and motor ramps deliberately bypass it. Speeds outside
that range use vinyl pitch and display a warning. A time-stretch window/lookahead
is necessary; onset/transient quality and device CPU/thermal behavior still need
real-device listening tests. Unit tests check pitch, stereo, underruns, loops,
seek, pause, motor ramps and sample-rate conversion, not subjective audio quality.

```bash
npm run test:audio
```

## Player Controls

- Loop length is measured in beats, not bars: 8 beats at 120 BPM is 4 seconds.
  Tap LOOP to toggle it; hold for 500 ms to cycle 4, 8, 16, 32 beats. Holding
  does not also trigger the short-tap action. An active loop keeps its original
  start when resized, provided the track has enough remaining audio.
- The pitch panel's minus/plus buttons adjust pitch by 0.1 percentage points;
  the separate pitch-bend buttons remain temporary speed nudges.
- Settings include independent Mute/Reverse visibility and six saved accent
  colors. Monochrome waveform progress follows the accent; spectral colors,
  uniquely colored CUE markers and the lime loop region keep their semantic colors.
- On desktop, only the header accepts dropped audio files; drops elsewhere
  are rejected without navigating away from the player.

### Background playback checks

Audio is routed directly from the AudioWorklet through master gain to the
AudioContext destination. The MediaStream/HTML audio output introduced in 1.13.0
has been removed to prioritize scratch response and avoid media-element startup
and pause events interfering with touch gestures.
Supported browsers request `navigator.audioSession.type = 'playback'` and expose
Media Session play/pause/seek controls. No silent keepalive audio is used.
Transport commands are sent independently of animation frames so lock-screen
controls do not depend on requestAnimationFrame running in the background.

Keep Screen Awake is enabled by default and can be disabled in settings. It uses
Screen Wake Lock on supported HTTPS pages, releases it while hidden, and requests
it again when the app becomes visible. The OS may deny or release a wake lock,
especially in power-saving mode. It cannot stop manual locking with the side button.

Actual iPhone background behavior still requires device verification: start audible playback,
lock the phone for at least 30 seconds, test lock-screen Pause/Play, then unlock
and check the waveform position. Also test an incoming call/another app taking
audio focus. Browser/OS interruptions cannot be overridden by Media Session.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
npx ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
npx ng generate --help
```

## Building

To build the project run:

```bash
npm run build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
npm test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
npx ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## License

VIBESKRTCH is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).

Audio time stretching uses unmodified `@soundtouchjs/core` 2.1.1 under MPL-2.0.
See `public/audio/NOTICE.txt` and the package's LICENSE for attribution and upstream source.

Key and BPM detection uses [Essentia.js](https://github.com/MTG/essentia.js) by the Music Technology Group, Universitat Pompeu Fabra, which is also distributed under the AGPL-3.0. Because the app is served over a network, anyone who uses a deployed instance is entitled to its complete source code, including any modifications.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
