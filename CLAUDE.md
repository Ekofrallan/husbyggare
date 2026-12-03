# Husbyggare – anteckningar för Claude

Webbapp för att rita ett hus (Sims-känsla) och se hur det byggs i verkligheten: grund, stomme, bjälklag,
tak/takstolar, VA, el, ventilation/energi. Användaren programmerar inte – Claude skriver all kod.
All text i appen och i kommentarer är på **svenska**.

- **Plan och status:** `PLAN.md` (faser, vad som är klart, kända förbättringar). Uppdatera den när något blir klart.
- **Att göra och idéer:** `ATT-GORA.md`. När användaren nämner en idé eller något att göra senare: lägg till den där (och committa). När något därifrån blir klart: bocka av och flytta till PLAN.md.
- **Stack:** Vite + React 19 + TypeScript, zustand (`src/store.ts`), Three.js via @react-three/fiber/drei, jspdf + svg2pdf.
- **Starta:** `Starta Husbyggare.cmd` eller `node node_modules/vite/bin/vite.js --port 5173`. Förhandsvisning: `.claude/launch.json`.
- **Kontroll:** `node node_modules/typescript/bin/tsc -b` och `npm run build` ska gå igenom.

## Server (Docker på användarens Windows-dator)
- `server/server.mjs` (bara Node, inga paket) skickar ut `dist/` och har API:t `/api/houses` (lista, hämta, spara med `baseRev` → 409 vid konflikt, ta bort → papperskorg). Husen ligger i `data/` (hus/, historik/ med 30 versioner, papperskorg/) – committas inte.
- `docker compose up -d --build` (eller `Uppdatera servern.cmd`) bygger och startar containern `husbyggare` på port 3002. Nås över Tailscale på http://desktop-4c6j7fc:3002.
- Appens sida: `src/io/server.ts` (Spara/Öppna, koppling till serverhuset i localStorage, hämtar nyare version vid fokus) och `src/ui/OpenDialog.tsx`. Vite-dev proxar `/api` till port 3002. Utan server faller appen tillbaka på Spara fil.

## Arkitektur
- `src/model/` – husmodellen är den enda sanningen (`types.ts`). Mått i mm, x höger, y nedåt. Rena funktioner i `ops.ts`, rum hittas med face tracing (`rooms.ts`), tak i `roof.ts`.
- `src/construction/` – byggdelslager räknas fram ur modellen: grund, stomme, bjälklag, tak (`roofLayer.ts`), VA (`plumbing.ts`), el (`electrical.ts`), ventilation/energi (`ventilation.ts`). Varje lager ger delar (3D), mängder, notiser och arbetsordning.
- `src/view3d/` – 3D-vyn och filterlistan (`visibility.ts`).
- `src/result/` – fas 6 (Resultat): samlad materiallista, à-priser (`prices.ts`, egna priser i `house.cost`), tidslinje, samlade varningar och checklista (`house.checklist`). Visas i `src/ui/ResultDialog.tsx`.
- Automatiska öppningar där en trappa kommer upp genom en vägg räknas fram i `src/model/stairpass.ts` (sparas inte).
- `src/editor/` – 2D-ritverktyget. `src/drawing/` – ritningsexport (PDF/DXF). `src/ui/` – paneler.
- Egna val sparas i husfilen (t.ex. `house.roof`, `house.va`, `house.energy`, `floor.heating`, `floor.el`).

## Bra att veta
- Husfiler (`*.hus.json`) är användarens egna ritningar och committas inte.
- Testa gärna genom att skriva ett hus till `localStorage['husbyggare.house.v1']` i förhandsvisningen och ladda om.
