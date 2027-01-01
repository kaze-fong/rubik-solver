# Rubik's Cube AI Solver (3×3, 4×4, 5×5)

An interactive web application that uses your webcam and the Gemini Live API to scan a physical 3×3, 4×4, or 5×5 twisty cube, validate the scanned stickers, compute a step-by-step solution locally in the browser, and guide you through every move with an interactive 3D cube and animated 3D virtual hands.

## Features

- **Live Camera Scanning & Voice Guidance:** Powered by the Gemini Live API (`BidiGenerateContent`) and Gemini Vision for real-time face capture and voice-guided solving.
- **Interactive Sticker Editor & Validator:** Highlights impossible corner/edge/center configurations and lets you click stickers to fix misreads before solving.
- **100% Client-Side Solvers:**
  - **3×3:** Local CFOP solver via `rubiks-cube-solver`.
  - **4×4 & 5×5:** Pure TypeScript reduction solver (center commutators, edge pairing, OLL/PLL parity resolution, and 3×3 finish) with self-verification—no external solver server required.
- **3D Interactive Visualization & Virtual Hands:** Uses `cubing.js` (`<twisty-player>`) paired with a Three.js holographic 3D virtual hands overlay that demonstrates each turn.

## Getting Started

### Prerequisites

- Node.js 20+
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

### Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create a local environment file from the example:
   ```bash
   cp .env.example .env.local
   ```
   Then set `VITE_GEMINI_API_KEY` in `.env.local`.

   > **Security note:** `.env.local` is gitignored. Never commit your API key, and avoid deploying a public static build with a personal `VITE_GEMINI_API_KEY` embedded in the client bundle.

3. Start the dev server:
   ```bash
   npm run dev
   ```

4. Build for production:
   ```bash
   npm run build
   ```

## Third-Party Assets & Libraries

- **3D Virtual Hand Models** (`public/models/hand-left.glb`, `public/models/hand-right.glb`): Sourced from [`@webxr-input-profiles/assets`](https://github.com/immersive-web/webxr-input-profiles) (`generic-hand`), licensed under the MIT License. See [`public/models/LICENSE.txt`](public/models/LICENSE.txt).
- **3D Cube Player:** [`cubing.js`](https://github.com/cubing/cubing.js) (`MPL-2.0 OR GPL-3.0-or-later`).
- **3×3 Solver:** [`rubiks-cube-solver`](https://github.com/slammayjammay/rubiks-cube-solver) (`MIT`).
- **3D Rendering:** [`Three.js`](https://threejs.org/) (`MIT`).

## License

This project is licensed under the [MIT License](LICENSE).

## Disclaimer

This is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Spin Master Toys UK Ltd or Rubik's Brand Ltd. "Rubik's" and "Rubik's Cube" are registered trademarks of their respective owners.
