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
| `--wood` / `--wood-deep` | `#6b4a2f` / `#33231a` | Heartwood in the ring disc |

Stage hues (`--ring-*`) have a darker value on paper and a lighter one inside
`.on-canopy`.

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

Birch grain under a wash of `--bg` on the page; bark inside the growth-ring disc.
No photographs: `src/no-photos.test.ts` fails on any other raster file.
<!-- 2026-12-28: "Remove the picutures" -->

Both are Poly Haven textures (CC0): `birch.webp` is `bark_willow_02` washed to
near-white, `bark.webp` is `bark_brown_02`.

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

## Copy voice

Plain declaratives, short sentences. No slogan triplets, no invented customers,
numbers or testimonials. The book is named as the source of the methods, never
quoted.
