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

Key and BPM detection uses [Essentia.js](https://github.com/MTG/essentia.js) by the Music Technology Group, Universitat Pompeu Fabra, which is also distributed under the AGPL-3.0. Because the app is served over a network, anyone who uses a deployed instance is entitled to its complete source code, including any modifications.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
