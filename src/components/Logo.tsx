/**
 * The Ideator logo: a woodpecker tapping the trunk that is the capital "I".
 * This file is the only home of the lockup geometry; the web header and the
 * PDF cover both draw from `LOGO`. The favicon (`public/favicon.svg`) is a
 * separate redrawing of the head for 16px. Rules for use: DESIGN.md, "Logo".
 */
import { useState, type ReactElement } from "react";

/**
 * Lockup outlines in one 969 x 250 box: "I" stands on y=250 and is 250 tall.
 * `trunk` and `letters` take the word colour, `body` and `foot` the bird
 * colour, `crest` the accent. The cheek stripe, eye and wing in `body` are
 * holes, so it must be filled with the even-odd rule; so must `letters`.
 */
export const LOGO = {
  width: 969,
  height: 250,
  trunk: "M131 0C150 5 168 5 187 0L185 17C178 20 175 27 175 37L175 206C175 221 181 229 191 233L191 250C171 246 153 246 134 250L140 239C143 232 144 224 144 212L144 89L154 72L144 57L144 37C144 27 141 20 133 17Z",
  body: "M140 69L91 53C80 42 63 43 55 57C51 82 25 104 15 144C4 192 40 222 127 250L130 242L138 239C114 220 100 202 98 180C97 164 103 152 100 134C96 112 77 103 88 83Z M86 70C68 69 62 86 58 99C55 109 48 116 38 122C51 94 50 59 86 70Z M42 134C68 128 76 166 108 225C66 196 54 154 42 134Z M71 60C71 57.8 72.8 56 75 56C77.2 56 79 57.8 79 60C79 62.2 77.2 64 75 64C72.8 64 71 62.2 71 60Z",
  foot: "M94 136C108 136 120 130 138 112L139 127C132 135 125 141 117 145C125 147 133 151 139 157L138 172C124 162 110 158 94 158Z",
  crest: "M88 42C74 16 44 3 0 11C21 19 36 33 45 55C54 39 69 34 88 42Z",
  /** d, e, a, t, o, r in reading order. */
  letters: [
    "M292 16L335 4.5L335 209C335 220 339 226 350 230L348 246C330 250 314 245 306 229C296 243 283 250 266 250C232 250 208 222 208 182C208 139 233 111 271 111C283 111 293 114 302 120L302 45C302 37 299 33 290 33Z M302 148C295 137 286 132 274 132C254 132 242 149 242 178C242 208 255 228 275 228C286 228 295 223 302 213Z",
    "M471 187L388 209C394 221 406 227 424 227C442 227 454 220 466 208L476 226C462 242 444 250 420 250C378 250 352 222 352 180C352 139 378 111 416 111C454 111 476 140 471 187Z M386 186L440 171.5C439 147 430 133 414 133C395 133 384 153 386 186Z",
    "M499 125C513 115 529 111 547 111C583 111 601 128 601 162L601 210C601 220 605 226 617 230L615 246C597 250 580 246 573 230C563 243 549 250 531 250C505 250 487 235 487 211C487 181 513 166 568 164L568 158C568 142 559 133 541 133C529 133 517 137 505 146Z M568 184C535 185 521 192 521 207C521 218 528 225 540 225C551 225 561 219 568 208Z",
    "M677 70L677 115L713 115L707 139L677 139L677 204C677 218 683 225 695 225C703 225 709 223 715 220L719 238C709 246 697 250 683 250C657 250 644 237 644 210L644 139L623 139L623 126C639 118 649 101 655 76Z",
    "M776.4 111.7C814.9 106.3 846.8 131 852.3 170.7C857.9 210.3 834.1 242.9 795.6 248.3C757.1 253.7 725.2 229 719.7 189.3C714.1 149.7 737.9 117.1 776.4 111.7Z M777.5 131.7C758.6 135.1 749.4 156.6 754.5 185.6C759.6 214.5 775.6 231.6 794.5 228.3C813.4 224.9 822.6 203.4 817.5 174.4C812.4 145.5 796.4 128.4 777.5 131.7Z",
    "M865 119L908 107.5L908 137C918 118 931 109 947 109C955 109 962 111 969 115L956 150C950 144 943 141 936 141C921 141 909 152 909 169L909 222C909 232 912 239 919 246C901 244 883 244 865 246C872 239 875 232 875 222L875 148C875 138 873 134 865 134Z",
  ],
} as const;

/**
 * The entrance, about 0.65s: trunk and letters grow up from the ground line
 * while the bird lands and taps twice, pivoting on its tail. Transform and
 * opacity only, so the parts stay in step while the page is still loading.
 * Without motion no rule applies and the finished logo is simply there.
 */
const ENTRANCE = `
@media (prefers-reduced-motion: no-preference) {
  .logo-grow { animation: logo-grow 260ms cubic-bezier(0.22, 1, 0.36, 1) backwards; transform-origin: 0 250px; }
  .logo-bird { animation: logo-tap 440ms 200ms ease-out backwards; transform-origin: 130px 246px; }
  .logo-knock { animation: logo-knock 360ms ease-out; transform-origin: 130px 246px; }
}
@keyframes logo-knock { 25% { transform: rotate(-9deg); } 45% { transform: rotate(0); } 70% { transform: rotate(-6deg); } }
@keyframes logo-grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
@keyframes logo-tap {
  0% { opacity: 0; transform: translateX(-14px) rotate(-9deg); }
  40% { opacity: 1; transform: rotate(-9deg); }
  62% { transform: rotate(0); }
  80% { transform: rotate(-5deg); }
  100% { transform: rotate(0); }
}`;

/**
 * The lockup for light grounds, in the theme colours.
 * @param className sets the height; the width follows from the viewBox.
 *   Keep it at 28px or taller (DESIGN.md, "Logo").
 * @param knocks a running count; each change after mount makes the bird tap
 *   the trunk twice.
 */
export function Logo({ className, knocks = 0 }: { className: string; knocks?: number }): ReactElement {
  const [mountedAt] = useState(knocks);
  return (
    <svg
      role="img"
      aria-label="Ideator"
      viewBox={`0 0 ${LOGO.width} ${LOGO.height}`}
      className={`block w-auto overflow-visible ${className}`}
    >
      <style href="ideator-logo" precedence="medium">
        {ENTRANCE}
      </style>
      <g fill="var(--accent)" fillRule="evenodd">
        <path className="logo-grow" d={LOGO.trunk} />
        {LOGO.letters.map((d, i) => (
          <path key={d} className="logo-grow" style={{ animationDelay: `${120 + i * 45}ms` }} d={d} />
        ))}
      </g>
      {/* Re-keyed per knock, which is what restarts the animation. */}
      <g key={knocks} className={knocks === mountedAt ? "logo-bird" : "logo-knock"} fill="var(--fg)">
        <path fillRule="evenodd" d={LOGO.body} />
        <path d={LOGO.foot} />
        <path fill="var(--amber)" d={LOGO.crest} />
      </g>
    </svg>
  );
}
