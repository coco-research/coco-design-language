# Signal: the Coco design system

Status: **Approved core system with optional edition layers.**

Born from a design bake-off: 13 designs over 5 rounds, and only the Signal family was kept.
Files: `layout.css` (structure), `signal.css` (core: tokens, type, components; this alone is Lite),
`color.css` (Color), `consult.css` (Consult, loaded after `color.css`), `native.css` (Native),
and `stage.css` (Stage).

## The philosophy in one line
**A calm page where only what is wrong speaks.** Ink on paper by default. Colour is a signal, never decoration.

## Five principles
1. **Colour means one thing, everywhere.** Blue = you are here, act, or in progress. Green = moving or done.
   Amber = a gap (a missing link, or blocked). Red = stale or failed (broken; must never be missed). Nothing else gets colour.
   No gradients, glass, glows or emoji. A page at rest has no colour: on overview pages, in progress and done may stay ink,
   because only what is wrong (or what the reader must act on) should speak.
2. **Size, weight and rules carry hierarchy.** It uses heavy rules (2px under page titles, 1.5px under sections,
   1px inside), a grotesk for words and mono for machine facts (keys, counts, dates).
3. **Numbers first.** Tabular figures, units set small ("12 days"), and every count with its denominator ("1 of 2").
4. **Dense but breathable.** Rows are about 44px, titles are 40px at most, and one page shows the whole picture.
   Quick 240ms entrances; nothing bounces.
5. **Both themes are designed.** Light is warm paper (Lite) or white (Color); dark is near-black with lifted ink.
   Blue has a fill token and a text token, so every pairing stays AA.

## Three editions, one system
| | **Lite** | **Color** | **Consult** |
|---|---|---|---|
| Use for | Daily work tools, dense lists, power users, home tools | Overviews, dashboards, leadership, anything people present | Work and client-grade material: polished business-consulting feel |
| Paper | Warm #F3F2EE | White #FFFFFF | White #FFFFFF |
| Rail | Black ink column; the active item is a blue block | Light grey; the active item is a blue pill | Navy #051C2C column; the active item is an electric blue block |
| Corners | 0 | 10px controls, 14px tiles | 4px controls, 6px tiles |
| Key numbers | Ruled columns; the number takes the meaning colour | Solid tiles, coloured only when the number carries that meaning | An exhibit ramp of blues (navy, deep #0B3A7A, electric #2251FF, cyan #00A9F4); the state lives in the mark |
| Colour | Blue, green, amber, red | Blue, green, amber, red | Blues only, plus one quiet crimson #A4262C for stale |
| Primary buttons | Outlined ink, blue for the one main action | Filled blue | Filled electric blue; the rest outlined in a thin line |
Everything else is identical across editions: type, spacing, rules, marks, dark theme and motion.
Consult proves rule 2: it removes the status colours and still reads, because every state keeps its shape and word.

### 4. Native
- **Use for:** desktop and Apple-native apps, menu-bar panels, and companion utilities.
- **File:** `native.css`, loaded after `layout.css` and `signal.css`.
- **Surface:** grouped light canvas (`#F2F2F7`, dark `#000000`) with flat elevated cards (`#FFFFFF`, dark `#1C1C1E`), `1px` hairline dividers (`#D1D1D6`, dark `#38383A`), soft inset sidebar pills (`8px` controls, `16px` cards), and a `3px` semantic top bar on key-number cards.
- **Flat rule:** zero glass, zero blur, zero decorative gradients. Native desktop/Apple surfaces follow system grouping geometry while keeping flat Signal tokens, AA contrast, and shape-plus-word marks.
- **Type:** shared `Schibsted Grotesk` and `Geist Mono` on the web (`SF Pro` and `SF Mono` in native Swift apps).

### 5. Stage
- **Use for:** launch pages, README demos, product showcases, and dark-first public surfaces.
- **File:** `stage.css`, loaded after `layout.css` and `signal.css`.
- **Surface:** obsidian ink rail (`#07090F`, dark `#03050A`) with a `3px` electric-blue active indicator, gallery paper (`#FAFAF8`, dark `#05070C`), bold `3px` header rules, framed `2px` metric cards with an inverted lead tile, and one unmistakable primary blue action.
- **Flat rule:** zero blue gradients, zero glass, zero glows. Stage carries high presentation contrast through solid flat surfaces, crisp rules, and framing alone.
- **Type:** shared `Schibsted Grotesk` and `Geist Mono` in product surfaces and README demos (company marketing sites may pair with `Archivo` and `Martian Mono`).

## Family and faces
Every product shares the Signal family — the five principles, anti-drift rules, state marks, one main action per view in blue, and honest copy. A product face adjusts only its ground, navigation geometry, corner radius, and product mark hue (kept distinct from the four meaning hues), never adding colour to states, data, or controls.

## Anti-drift verification
Run `node scripts/check-editions.mjs` to check every edition against the Signal rules:
- zero decorative gradients (`linear-gradient`, `radial-gradient`, `conic-gradient`) and zero glass/blur (`backdrop-filter`, `filter: blur`);
- every `.mark` renders both shape and word (`● ◐ ○ ◇ ▲`);
- WCAG AA text contrast (`>= 4.5:1`) across light and dark themes;
- shared `Schibsted Grotesk` + `Geist Mono` typography, zero external network requests, zero horizontal overflow at `1440px` and `390px`, visible keyboard focus rings, and `prefers-reduced-motion` compliance.

## Tokens (core)
- Type: Schibsted Grotesk (title 40/40 at 650 and -0.035em; section 17/22 at 700; body 14/21), Geist Mono 11-12 for labels.
- Blue: fill #1234FF / text #1234FF (dark: fill #2F4BFF, text #8FA2FF).
- Meaning colours: green #0B7A45 (fill #047857), amber #9A5200 (fill #F5B301 with dark ink), red #C42414 (fill #C8281E).
- Ink: #0B0B0B, ink-2 #3C3C37, ink-3 #5F5F58 (dark: #ECEAE4, #C1C0B9, #929089). All text pairs are AA or better.

## Rules for any agent building with Signal (anti-drift)
1. Before adding a colour, name the meaning it encodes. If it is not one of the four, use ink.
   (In Consult the blue ramp only ranks tiles and chart series; it never stands in for a state.)
2. Every state needs its word and its shape (● ◐ ○ ◇ ▲). Remove the colour and the screen must still read.
3. Build from the parts that exist: Plan ⟷ Truth row, mark, key number or tile, coverage bar, rule-headed
   section, toast, field, check, pressed filter button, rail label, skip link. A new component needs a reason in its PR.
   Face: a square member picture at 24, 32, 40 or 88.
   Rail member: face, name, presence and a switch button in the rail.
   Count: a small mono tally on the paper, hidden when empty.
   Row description: the 14/21 line under a row title.
   Thread and turn: the chat column, the who-line and the you panel.
   Composer: the message field with its bar.
   Technical details: the mono disclosure for developer text.
   Split: list plus a 360px detail, one column under 1100px.
   Gate: the centred invite column.
   Dialog: the raised panel, with the scrim behind it.
4. Pick the edition per app; never mix rails or corner styles inside one app. Inside an app, the app's edition wins
   over this mapping.
5. Both themes are checked before any UI PR merges (light, dark, 390px phone).
6. Overview screens open with an action title: one sentence stating the takeaway with its numbers
   ("3 of 4 epics are in progress, but only 2 of 7 planned stories are moving..."), not a description of the page.

## Which edition
- **Lite:** settings screens, developer tools and internal consoles.
- **Color:** standalone reports, leadership views, dashboards and client-facing pages.
- **Consult:** anything for work or clients, such as decks turned into apps, client dashboards and work reporting views. No firm or client branding lives in the system itself.
- **Native:** desktop and Apple-native apps, menu-bar panels and companion utilities.
- **Stage:** launch pages, README demos, product showcases and dark-first public surfaces.

## How to use it in an app
1. Fonts: npm apps `npm i @fontsource-variable/schibsted-grotesk @fontsource-variable/geist-mono`; plain HTML apps
   copy `fonts/` and load `fonts.css` first (it holds the two @font-face rules; licences are in `fonts/`).
2. Import in this order: (`fonts.css` for plain HTML) → `layout.css` → `signal.css` → optional edition layer (`color.css`, `color.css` + `consult.css`, `native.css`, or `stage.css`).
3. Set `data-theme="light|dark"` on `<html>`; follow `prefers-color-scheme` on first load, and let a toggle persist the choice.
4. Build markup from the parts the CSS styles (`.rail`, `.page-head`, `.kns`/`.kn`, `.rows`/`.row`, `.pt`, `.mark-*`, `.epic`,
   `.bar`, `.toast`): a state is a `.mark` (shape + word), a plan-versus-truth comparison is a `.pt` row, a key number is a
   `.kn` tile. The edition screenshots in the coco-design-language README show these parts in use.

