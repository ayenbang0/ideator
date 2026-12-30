# Ideator: design record

One system for the app, local or on the web, in the Heartwood
direction: a dendrochronology field station in an old-growth forest, kept
minimal. Calm flat grounds, hairlines instead of cards, 4px radius, a small
shadow only on overlays (dialog, toolkit), no photographs.

## Screens

- `/` is the product: intake (prompt, provider, model), then the session
  (current question, growth rings, stage map, idea shelf, history, pivot
  notice, toolkit, PDF).
- **Never put a landing, marketing or hero page in front of the product: `/`
  opens the intake.** Why: you go straight into the product.
  <!-- 2026-12-28: "No need for the main page, just jump into the actual product." -->
- The web build (`NEXT_PUBLIC_SITE=1`) is the same screens, offering the
  API-key providers only.

## Interaction

- **Providers, models and every other value from a known set are picked from a
  list; never ask the user to type an ID.** Why (*inferred*): nobody knows IDs
  by heart.
  <!-- 2026-12-28: "Choosing models should be a dropdown instead of inserting the id" -->

## Palette

Tokens live in `src/app/globals.css`; never write raw colours in components.

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#e9ecdd` | Page ground, birch paper |
| `--surface` / `--surface-2` | `#f5f6ec` / `#dce2c6` | Panels, lichen tint |
| `--fg` / `--muted` | `#15231a` / `#3d4d39` | Ink, secondary text |
| `--border` | `#b3bd9b` | Hairlines |
| `--accent` | `#2f5d34` | Moss: links, focus, selection |
| `--amber` | `#e7a13a` | Chanterelle: primary actions, the newest ring |
| `--canopy` / `--canopy-fg` / `--canopy-muted` | `#10231a` / `#e9ecdd` / `#b6c4a4` | Dark bands, code |
| `--heartwood` / `--sapwood` | `#bd8f5c` / `#ead9b0` | Finished and living wood of the rail's tree and trail |
| `--wood` / `--wood-deep` | `#6b4a2f` / `#33231a` | Ring lines; knots and pith |
| `--ring-newest` | `#b96f05` | Amber as a line on paper |

The printed rings keep one hue per stage, in `src/pdf/theme.ts`.

## Logo

- **Logo work is drawn by the slow model, as hand-built vector shapes.** Why
  (*inferred*): a quick pass looks AI-made.
  <!-- 2026-12-28: "The slow model should design the logo" -->

**Idea.** A woodpecker gives the tree nothing: it knocks, listens, and moves
to the next spot until the sound changes. The bird is the agent asking; the
trunk it works on is the capital "I" of Ideator, the user's own idea.

**Construction.** Drawn by hand as flat vector shapes in
`src/components/Logo.tsx`, the only home of the lockup geometry; the web header
and the PDF cover both read it. The "I" is a trunk with a notch where the bill
lands. The bird never touches it: the ground shows between bill, foot, tail and
trunk, and between head and crest, so the logo survives in one colour. The
underside of the bill slopes 15 degrees, and the tops of d, t and r and the bar
of the e are cut to that slope. The letters are drawn for this word, not set in
a font; never retype the name beside the bird.

| Ground | Bird | Trunk and letters | Crest |
| --- | --- | --- | --- |
| Paper | `--fg` | `--accent` | `--amber` |
| Canopy | `--canopy-fg` | `--canopy-muted` | `--amber` |
| One colour | ink, moss or black | same | same |

No gradients, shadows, outlines or texture fills. Clear space: a quarter of the
logo's height on every side. Minimum height 28px (10mm in print); below that use
`public/favicon.svg`, the head and trunk on a canopy tile. A change to the bird
in one file must be redrawn in the other.

**Motion.** On first load the letters grow from the ground line and the bird
lands and taps twice, about 0.65s in all.

## Type

National Park for display (headings, buttons) and Alegreya Sans for body text,
loaded by the root layout. Monospace only where code is the content. Prose lines
stay under about 70 characters (`max-w-prose`).

## Textures

Birch grain under a wash of `--bg` on the page, and a bark strip on the PDF
cover. The rail has none: its tree is drawn.
No photographs: `src/no-photos.test.ts` fails on any other raster file.
<!-- 2026-12-28: "Remove the picutures" -->

Poly Haven textures (CC0): `birch.webp` is `bark_willow_02` washed to near-white.

## Motion

**"Minimal" limits surfaces and graphics, never motion: every new state change
is animated,** except the two cases below that are never animated. Why
(*inferred*): motion carries the personality.
<!-- 2026-12-28: "also you need more animations" -->

Every motion answers something: a press, an answer sent, content arriving or
changing place. Rules live in `src/app/globals.css` (and `Logo.tsx` for the
bird). All of it is off under `prefers-reduced-motion`; the resting style is
always the finished state.

- Entrances: intake, question card, pivot notice, finished idea, growth rings.
- Arrivals: added rows, photos, errors, sign-in terminal, new history entries
  and captured quotes rise in (180 ms).
- Changes of place: ranked items slide (220 ms, `use-slide-on-reorder.ts`); a
  drawn card turns up; disclosures unfold.
- Feedback: 0.97 press scale; the woodpecker knocks twice each time a question
  is answered or skipped.
- Never animated: the Toolkit palette (keyboard-driven) and typing.

## The rail

The dark band beside the question (`SessionRail`, `GrowthRings`, `StageMap`)
holds three things: the tree, "Question N of about M" with the stage's hint, and
the stage trail.

- **Few strokes on open ground: no dots, dashes, bands or texture as
  decoration.** Every mark in the tree is an answer, a pivot or the next
  question. Why: dotted guides and stage bands read as a dartboard full of noise.
  <!-- 2026-12-28: "Even though it is like a forest, it should be a minimalistic forest!" -->
- **The tree** is one cut trunk. Its bark is there from the first question and
  wood grows out from the pith to meet it, one ring per question, so the filled
  share is the progress. Finished stages are heartwood, the current one is pale
  sapwood, the newest ring is the amber living edge. One outline shows the ring
  the open question will grow, a fainter one where the stage ends. A pivot
  leaves a knot that later rings bend around; a skipped ring is dashed.
- **The trail** is a footpath with a station per stage and an amber walker, who
  waits short of the next station until the stage changes. Only the current
  stage has a count, at 16px.
- **Under `lg`** the rail is a strip: a 64px tree of wood, stage lines and living
  edge only, the count, the stage, and one bar per stage.

Motion, in `globals.css` under "The tree" and "The trail":

- Entrance: bark, then rings, open from the pith; the path is drawn downward.
- Next question being written: sap runs round the coming ring's outline. When it
  arrives the outline is drawn once round.
- Answer: wood pushes out to that outline, the old edge turns to a ring line, the
  count ticks and the walker moves on.
- Pivot: the rings bend and the knot sets.
- Stage hand-off: sapwood darkens to heartwood from the pith outward, the walker
  reaches the station, and the next stage's end opens out.
- Finished: a swell runs from pith to bark, then the bark closes in amber.

## Copy voice

Plain declaratives, short sentences. No slogan triplets, no invented customers,
numbers or testimonials. The book is named as the source of the methods, never
quoted.
