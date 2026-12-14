---
name: Parlour
description: Learn a language properly. Cream paper, ink navy, sand discs, and geometry as composition, with colours that each mean one thing.
colors:
  cream-paper: "#F5F1E8"
  ink-navy: "#102A47"
  ink-navy-deep: "#0A1D33"
  ink-navy-mid: "#3C5570"
  slate-grey: "#5F6B7E"
  muted-blue-grey: "#506277"
  card-white: "#FFFFFF"
  note-cream: "#FDFBF6"
  vermilion: "#E94B16"
  vermilion-deep: "#A8371C"
  vermilion-text: "#B23A18"
  vermilion-tint: "#FCEBE3"
  ochre: "#E3A72F"
  ochre-text: "#855A08"
  sand-tone: "#E9DFC9"
  sand-wash: "#E7DCC3"
  brick-danger: "#B23A22"
  brick-tint: "#F6E4DF"
  pine-success: "#2C744A"
  pine-tint: "#E3EFE7"
  night-bg: "#0C1B2B"
  night-surface: "#12253B"
  night-wash: "#1E3A5A"
  night-vermilion: "#E07148"
typography:
  display:
    fontFamily: "'Source Serif 4', 'Source Serif Pro', Charter, 'Bitstream Charter', 'Iowan Old Style', Georgia, Cambria, serif"
  body:
    fontFamily: "Inter, 'Segoe UI Variable Text', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "16px"
  label:
    fontFamily: "Inter, 'Segoe UI Variable Text', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "13px"
rounded:
  sm: "2px"
  md: "4px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  2xl: "48px"
  3xl: "64px"
components:
  button-primary:
    backgroundColor: "{colors.ink-navy}"
    textColor: "{colors.card-white}"
    rounded: "{rounded.sm}"
    padding: "13px 20px"
  button-primary-hover:
    backgroundColor: "{colors.vermilion}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.sm}"
    padding: "13px 20px"
  answer-option:
    backgroundColor: "{colors.cream-paper}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.sm}"
    padding: "15px 16px"
  keyword-chip:
    backgroundColor: "transparent"
    textColor: "{colors.muted-blue-grey}"
    rounded: "{rounded.sm}"
    padding: "7px 10px"
---

# Design System: Parlour

Reference implementation of every screen described here: `docs/overhaul-prototype/index.html` (open it through the dev server, `/docs/overhaul-prototype/index.html`). Its `screens.js` holds the generators and the screen list, its `overhaul.css` the rules. Where this file and the prototype disagree, fix the prototype or this file, not the app.

## Overview

**Creative North Star: "The Composed Room"**

Parlour is a sparse, architectural room, not a dashboard. It should feel like stepping into an abstract painting that happens to teach a language. Space comes first, then typography, then one dominant geometric gesture per screen, then small supporting details. The visual grammar comes from Kandinsky (discs, arcs, points) and Klutsis (axes, diagonals, tension), filtered through minimalism. They are sources of grammar, never pastiche.

The system is calm, precise, editorial and slightly strange. Rows sit open on cream paper and are separated by hairlines; there are no stacks of lifted white cards. Titles and content headings are set in a serif; interface chrome stays sans. Shapes are flat, clean and geometric, with no grain, texture or gradients (a textured, painted look was tried on 2026-09-29 and rejected). Every colour means exactly one thing (see Colour semantics).

It explicitly rejects the gamified language-app look (mascots, streak flames, confetti, glossy lifted cards) and the generic SaaS dashboard (a stack of white cards with an illustration bolted on).

**Key Characteristics:**
- Cream ground, ink-navy structure, tonal sand discs, a small vermilion accent, ochre for "waiting for you", pine and brick for right and wrong.
- Exactly one dominant geometric gesture per screen; everything else is type, rows and space.
- Serif for content, sans for chrome; system-font stacks, no webfonts.
- Flat by default; depth from hairlines and scale, never shadows.
- Sharp geometry: 2px radii, no pill controls.
- Every page has its own hero composition and its own nav icon, drawn from the same parts.
- A full dark theme that follows the system and can be forced.

## Colors

A near-monochrome paper-and-ink palette. Accent colours are punctuation, not fill.

### Primary
- **Ink Navy** (#102A47): Text, structure, primary buttons, and the default fill of geometry. Hairline borders are navy at low alpha.
- **Ink Navy Deep** (#0A1D33): Press state of primary actions.
- **Ink Navy Mid** (#3C5570): Secondary text actions such as back links.

### Secondary
- **Vermilion** (#E94B16): "Here and now". Never a large fill, except as a single accent shape in a hero.
- **Vermilion Text** (#B23A18): The darker vermilion for small text (labels, figures) where the bright one fails contrast on cream.
- **Ochre** (#E3A72F): "Waiting for you": due and new. A shape or marker, at most once per screen. For figures and small text use **Ochre Text** (#855A08 on light, #E3A72F on dark).
- **Vermilion Deep** (#A8371C): Accent text that needs more contrast.

### Neutral
- **Cream Paper** (#F5F1E8): The page and, deliberately, every container's ground.
- **Sand Tone** (#E9DFC9): The tonal fill for large discs and arcs, and the quiet region behind the Journey mountain.
- **Sand Wash** (#E7DCC3), **Note Cream** (#FDFBF6): Rare washes for regions that need to sit forward or back.
- **Card White** (#FFFFFF): Text on filled buttons and the vermilion or brick accents only.
- **Muted Blue-Grey** (#506277; darkened from #55677D on 2026-12-03 to clear 4.5:1 on the sand wash): Secondary and muted text, empty tracks' labels.
- **Hairlines**: Ink Navy at 16 to 18% alpha.

### Semantic
- **Pine** (#2C744A, tint #E3EFE7; darkened from #2F7A4D on 2026-12-03 to clear 4.5:1 on its own tint): Finished or right.
- **Brick** (#B23A22, tint #F6E4DF): Wrong or needs redoing.

### Dark theme
Night Bg (#0C1B2B) ground, Night Surface (#12253B), Night Wash (#1E3A5A), navy and cream swapped (text cream, "navy" shapes cream), sand tone becomes #16304B, pine #56A878 (was #52A374, raised for 4.5:1 on its tint), brick #E87A63, vermilion text #F0784A. Hairlines become cream at 18% alpha.

### Colour semantics
Every colour has one meaning, everywhere in the app. State is never carried by colour alone: always a word, a mark or a shape as well.

| Colour | Meaning | Examples |
|---|---|---|
| Vermilion | Here and now: the one thing you are on or should do next | Current unit and its ring, the Continue line and dot, the active nav tab, focus rings, primary-button hover, a track's progress marker, your true position on the Journey mountain, the live recording stop square and outer ring |
| Pine green | Finished or right | Completed unit or level accent, full progress line, correct answer, completed stretch of the Journey, Easy grade, a passed test, a met keyword, "Complete" |
| Brick red | Wrong or needs redoing | Incorrect answer, the Again grade, marks in a learner's own text, error messages |
| Ochre | Waiting for you: due or new | Review door, due counts, new-story markers, not-yet-reviewed deck words in the Reader (when marks are on), confidence gaps, the Hard grade |
| Navy | Structure and ordinary content | Text, shapes, buttons, partial progress fill, streak dots, a selected answer or tense, score-track markers |
| Sand and grey | Background, or locked and not yet | Discs, empty tracks, locked units (faded, grey accent), row thumbnails with nothing due |

### Named Rules
**The One Meaning Rule.** Vermilion means "here and now", pine means "finished or right", brick means "wrong", ochre means "waiting for you". Do not borrow a colour for decoration where it would read as one of these states.
**The Illustration Rule.** Illustration follows the same table. A page's hero carries one vermilion accent that marks "you are here" (Home's knob, Lessons' point). Row thumbnails, exercise art and flash-card art use a grey accent, turning ochre only when the row has something due or new. A completion screen (lesson complete, test passed, all caught up) uses pine.
**The One Voice Rule.** If vermilion appears on more than one competing element on a screen, one of them is wrong.
**The Paper Rule.** Containers share the page's cream ground. White is for text on fills, not for lifting a surface off the page.
**The No Gradient, No Texture Rule.** Flat fills only.
**The Punctuation Rule.** Vermilion and ochre are a dot, a hairline, a small square. A large block of either is the exception.

## Typography

**Display Font:** Source Serif 4 (with Source Serif Pro, Charter, Iowan Old Style, Georgia, Cambria, serif)
**Body/UI Font:** Inter (with Segoe UI Variable Text, system UI faces, Arial, sans-serif). Confirmed: keep this system stack; no webfont is loaded.

**Character:** A transitional serif with a large x-height for titles and reading content against a plain neutral sans for interface chrome. The app works offline, never flashes unstyled text, and respects system font size.

### Hierarchy
- **Page title** (serif 400, clamp 2.4 to 3.2rem on phone, 4.4rem on desktop, line-height about 1, letter-spacing -0.02em): once per page, beside the hero.
- **Section heading** (serif, 1.3 to 1.4rem): "Explore", "Skills", shelf titles.
- **Row name** (serif, 1.15 to 1.3rem): rows, cards, unit titles.
- **Figure** (serif, 1.6 to 2.6rem): due counts, big stats, in ochre text when they mean "due".
- **Body** (sans, 16px): descriptions, in muted blue-grey when secondary.
- **Label** (sans 600, 12 to 13px): counts, tabs' small text, chips.
- Reader text: 1.125rem, line-height 1.6, measure about 34em; there is no text-size control (removed 2026-09-30). Speaker names in stories are vermilion, uppercase, semibold, 0.82em of the text, with slight tracking (the lesson-dialogue style the user asked to keep). Words read as plain text, with no status underlines by default; every word is tappable. A word you have looked up gets a faint 1px ochre underline wherever it appears in that story. An optional switch, "Mark words you're learning", adds a dotted underline to words in your deck (ochre until first reviewed, navy after); new and known words stay plain either way.

### Named Rules
**The Serif-For-Content Rule.** Titles and content headings use the serif; controls, labels and chrome stay sans.
**The Paradigm Rule.** A grammar screen shows forms in a table, never buried in prose.

## Layout

Open rows on cream separated by hairlines; whitespace is the primary structure. Spacing follows a 4px base (4, 8, 12, 16, 24, 32, 48, 64). Page gutter 20px on phone, 56px (max width 940px) on desktop.

- **Phone (up to 639px)** is the primary device. **Bottom navigation** (62px, a 1px navy hairline on top, 26px icons, 10.5px labels in weight 500). Everything on phone runs one step lighter than desktop; see The Phone-Weight Rule below.
- **Tablet (640 to 1023px)**: the phone layout as a centred column, 640px wide, with the bottom nav limited to 560px.
- **Desktop (1024px and up)**: a 210px sidebar with the Parlour wordmark and tagline, a 3px navy edge, and the six sections.
- **Focus screens hide navigation entirely**: lessons and their exercises, the level test, Speaking and Writing Studios, drillers, review, and sheets. The only way out is the close button.
- **Desktop specifics**: the unit path keeps phone geometry (460px wide) so its line never reaches the labels; focus screens sit in a centred 720px column; the streak line and grid stay 30em wide.
- **Page header**: serif title top-left, one-line lede (max 11.5em) beneath, the hero at top-right. Header minimum height 150px on phone and tablet, 236px on desktop. On tabs whose hero rests on a ground line (**Home, Lessons, Library, Decks**), the hero's `y=170` baseline sits flush on a single full-width navy horizon rule (`1.5px` desktop/tablet, `1.25px` phone) with no separate local stub line; on Library (`>= 640px`), the `Parlour · Saved · My Texts` subnav shares that horizon baseline to the left of the book bars and drops cleanly below it on phone.
- **Heroes** are 176 x 129 on phone and tablet, sitting 38px from the top, anchored right; 266 x 194 on desktop. (They were 252 x 184 and 380 x 277 at first; the user found them overwhelming and they were cut by 30% on 2026-09-30.) Keep title and lede clear of the artwork (shorten diagonals and axes rather than letting them run under text).

### Named Rules
**The Phone-Weight Rule.** On phone (up to 639px) everything is one step lighter than desktop, because the same strokes read heavier on a small screen: 3px and 2px rules become 1.5px, inset outlines drop by half a pixel (2px to 1.5px, 1.5px to 1px), weights 600 to 800 become 500, headings are regular, and the navy fills in illustrations, marks and thumbnails are mixed 80% with the background. The phone values live in `@media (max-width: 639px)` blocks inside each stylesheet's overhaul section (marked "The Composed Room overhaul"); a new heavy style needs its own light phone value there.

## Elevation & Depth

Flat by default. `--shadow` exists but is unused. Depth comes from hairlines, a heavy 3px navy rule on desktop (sidebar edge, section starts; 1.5px on phone), sand discs behind content, and scale contrast. Sheets are separated from the page they sit over by dimming the page to 35% and giving the sheet a 3px navy top rule.

### Named Rules
**The Flat-By-Default Rule.** No resting shadows. Hover changes a hairline to navy or fills a control, never lifts it.
**The Mouse-Only Hover Rule.** Hover styles apply only on devices that can hover (`@media (hover: hover)`). On a phone a hover state sticks to the last thing tapped, so a filled hover would leave the next question's button or card coloured.

## Shapes

Sharp and architectural: 2px on controls, 4px only where a container needs a corner. **No pill, no capsule, no chip-shaped primary control.**

### The Arched Parlour (the app's mark)
The brand mark, the Home hero, and the Home nav icon share **The Arched Parlour** (6A-1): a flat architectural arch framing a warm sand opening, a sweeping left drapery curve, a hanging vermilion pendant orb, and (on square icons/favicon) a ground sill. The Home hero (`engine/art.js`, `HEROES.home`) uses a slimmer 10px arch wall resting flush on the single `1.2px` `y=170` ground baseline (no separate sill bar) with the pendant inside `<g class="rise">`. The Home nav icon (`NAV_ICONS.home`, 30px) renders the arch outline, curtain sweep, sill, and orb — turning the orb vermilion only when Home is active or hovered.

**Brand assets (`assets/icons/` & Android mipmaps, 2026-12-08).** `logo-light.svg` (Cream Paper ground, Ink Navy arch/drapery/sill, Sand Tone opening, Vermilion orb) and `logo-dark.svg` (Night Bg ground, Cream arch/drapery/sill, Night Wash opening, Vermilion orb) are the full-detail masters. App and Play icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`) and Android launcher mipmaps (`android/app/src/main/res/mipmap-*/ic_launcher*.png`, background `#0C1B2B`) render the dark tile; `icon-maskable-512.png` and `ic_launcher_foreground.png` scale the mark inside their circular safe zones. `favicon.svg` uses slightly heavier arch/sill/orb proportions on the rounded dark tile and omits the 3.2px pendant cord so it stays legible at 16–32px. The desktop sidebar brand button (`index.html`, `.nav-brand-icon`) renders the same arch using `.mk-navy`, `.mk-sand`, `.mk-line`, and `.mk-acc`. After changing an icon, bump its `?v=` and `sw.js` CACHE_VERSION.

### Page heroes
Each page has its own single composition, built from sand disc/opening, navy shapes, hairlines and one vermilion accent:
- Home: The Arched Parlour (above).
- Lessons: a navy half-disc on a baseline, hairlines rising to a vermilion point.
- Library: bars of unequal height, one outlined, with a vermilion circle.
- Workshop: a pivoting beam, a navy circle, a vermilion square.
- Decks: layered outlined cards in front of a navy card, a vermilion edge line.
- Journey: a navy start point, a curve, a vermilion square destination.

### Level marks (A1 to C1)
Five fixed two-part compositions on a sand disc, one accent each: A1 a half-disc on a baseline; A2 two overlapping discs and a diagonal; B1 a navy quarter-disc and a square; B2 a navy right triangle crossed by a vertical; C1 an arc over a small disc crossed by a diagonal. The accent colour follows state: pine when the level is complete, vermilion for the level you are on, grey otherwise.

### Unit marks and story covers (generated)
Each unit, and each library story cover, gets its own composition generated from its id (`unitMark(seed)` in the prototype; deterministic: the same id always gives the same picture). Rules: one sand disc (radius 21 to 25, slightly offset); one navy form from eight (half-disc, quadrant, small disc, ring, right triangle, band, big overlapping disc, two opposite quarters) rotated in 90 degree steps; optionally a hairline axis or a second, smaller navy form on the opposite side (never beside a navy disc); exactly one accent (dot or square) placed roughly opposite the main form. The accent follows state (pine complete, vermilion current, grey locked). Use the story or unit id as the seed, for example `b2-32`.

### Named Rules
**The Earned Object Rule.** A geometric object appears only if it carries meaning (state, axis, movement). Never add one because a screen feels empty.

## Components

### Buttons
- **Primary:** small rectangle (2px radius), navy fill, cream text, 13px 20px padding, 15px semibold. Hover fills vermilion; press deepens to navy deep. Disabled at 35% opacity.
- **Ghost:** transparent, 1.5px navy inset outline; hover fills navy.
- **Continue line:** the primary action on a page may carry a 1.5px vermilion rule running out to the edge with a small vermilion dot near its end. One per screen.
- **Text action** (`linkbtn`): muted, underlined 1px, 4px offset; danger variant in brick.
- **Choice block** (welcome flow): full-width 1.5px navy outline, serif label with a drawn arrow; hover fills navy.
- **Time options** ("Short on time?"): four small outlined rectangles (5, 10, 20, 30 min) directly under Resume lesson on Home, each opening the study plan.

### Tabs and segments
Tabs are type on a rule: serif labels on a 1px hairline, the selected one navy with a 3px navy underline. Segments (time picker) are rectangular outlined options; the selected one fills navy.

### Navigation
- Six sections: Home, Lessons, Library, Workshop, Decks, Journey. Each has its own icon at 30px, a small composition of navy shapes plus one accent: Home the arched parlour, Lessons a half-disc with lines rising to a point, Library bars with a circle, Workshop a pivoting beam with a square, Decks layered cards with a coloured edge, Journey a path to a square.
- Only the active or hovered item shows its accent in vermilion; the rest are single-colour. The active item takes a vermilion bar on the rule (2px on top on phone, 6px at the left on desktop) and its accent nudges 2px. Labels 10.5px (phone) or 15px (desktop).

### Rows
Open rows on 1px hairlines: serif name, muted description, a figure only when it decides whether to open the row (due counts in ochre), and a 72px two-shape thumbnail on the right. No card frames, no shadows. Level rows lead with the level mark, the code in serif, the level name, a track and a count ("Complete" in pine at 100%).

**Library exceptions (the user's call, 2026-09-30).** Three Library pieces keep their earlier design instead of open rows:
- **Stories** are a grid of cover tiles (cover on sand, title beneath), because shelves hold dozens of stories and a grid scans faster than rows. Only the cover art is new: the generated story mark, pine once read.
- **Continue reading** keeps its boxed card with a vermilion side bar and a progress track.
- **Recommended for you** keeps its cards with tinted "Comfortable" and "Challenging" badges and a Read now button.

Don't restyle these toward rows without asking.

### Progress tracks
A 3px hairline track with a navy fill and a vermilion marker at the current position. At 100% the fill is pine and the marker disappears. Score and skill tracks use a navy marker.

### The Journey
- The whole Journey column (streak, mountain, rows and the detail views) shares one measure, 34em, so every right edge lines up; the hero stays at the right of the page header.
- Order: hero, Consistency (streak, best and rank, the 30-day grid: navy squares for active days, a vermilion ring on today), the **mountain**, then quiet rows that open their own screens (Can-Do Passport, Grammar and vocabulary, Skills, Milestones, Account and appearance).
- **The mountain**: a right-triangle ridge, A1 at the left to C1 at the summit, in five equal bands. The climbed part is solid navy, the rest an unfilled sand region with a dashed ridge; gates between levels are green when passed and hollow otherwise; a hollow square flag marks the summit. The vermilion marker sits at the learner's true position between the gates (completed levels plus the fraction through the current one). A sand disc sits behind the upper ridge.

### Lesson exercises
- **Answer options:** bordered rectangles (2px radius) with a letter key. Neutral 1.5px hairline outline; hover navy outline; selected 2px navy outline on a light sand fill. Correct: pine outline, pine tint, drawn tick. Incorrect: brick outline, brick tint, drawn cross; the correct answer also shows pine. Correctness is always a mark and a word too.
- **Feedback strip** sticks to the bottom: 3px pine or brick top rule, tint fill, serif title with drawn mark ("Correct", "Not quite"), one line of explanation, Continue in pine or brick.
- **Typed answers:** a 1.5px field, accent keys (á é í ó ú ñ ¿ ¡) as 38px squares beneath.
- **Listen:** a 96px navy disc with a cream play triangle. **Speak:** a 96px navy disc with a quiet hairline ring at rest (cream inner dot); while live, the disc stays navy and vermilion appears as punctuation (the inner stop square and outer hairline ring), alongside a timer and navy waveform.
- **Match pairs:** two columns of options; matched pairs pine.
- **Dialogue:** speaker label in small caps sans, line in serif; the learner's lines indented; reply options as answer options.
- **Keyword chips** (writing, tests): outlined rectangles, turning pine with a tick as the learner uses each word. Word counter below the field.
- **Driller setup options** (Level, Track, Practice style, Session mode, Number of questions): text choices on a line, like tabs. The chosen one is in the full text colour with a 2px navy underline, the others muted serif; no boxes or fills. The group label is a small muted sans line above.
- **Reader header**: one slim bar above the title with "← Library" at the left and "○ Save" (or "● Saved") at the right, both muted text actions; then the title and its level; then the "Mark words you're learning" switch on the left, before its label. My texts stories use the same bar with just "← My texts". Spoken lines in stories are indented about 21px.
- **Floating narration player** (Library reader): a flat sand surface (deep blue-navy in dark) under a 2px primary rule, so it reads as its own object over the text. Play and pause are solid shapes in the button's foreground colour (the button is the primary colour, so an outlined icon would vanish). Progress is a 4px bar, the played part in the primary colour and the rest a 30% wash of it, with a small round thumb. The paragraph being read gets a lighter wash than the player so the two never merge. On phones under 560px the player sits just above the bottom bar and the report flag moves above it.
- **Home continue card**: the unit line, the lesson title, "Lesson NN", then progress. A bilingual title ("English - Hungarian") is split at the dash: the second language sits on its own quieter line. The lesson's grammar note is not shown here; it is authoring metadata.
- **Hungarian Cultural Exam** (Workshop > Exam Preparation): a hub, not a tabbed page. The first screen is the title, one line of context and five rows (Facts and artifacts, Vocabulary, Targeted questions, Matching practice, Mock exams), each with a muted gloss and a figure. Each row opens its own screen; where a section has several items it lists them as the same rows (the six categories, the question sets, the four matching modes, the three mock exams) and only the chosen item opens, so one category's facts, one question set or one exam is on screen at a time. One back link above the title always goes up one level. Opening the exam always lands on the hub.
- **Studio topic lists** (Speaking and Writing, every tab): topics sit open on the page with space between them and a navy rule above the list: no outline, box or side line around a topic. Titles in regular serif. Conversation scenarios and written exchanges are one column of left-aligned rows: level and length as quiet metadata, the roleplay as a muted line (not vermilion), the situation, then the competency as a plain line with its icon and no box.
- **Review card swipe** (Decks, phone): dragging the card shows the rating it will give: a brick outline and tint with "Again" to the left, a pine outline and tint with "Good" to the right. The cue clears when the next card appears.
- **Learner text feedback:** the learner's version struck through in brick, the correction in pine serif, a one-line reason in muted sans; marks inside running text are dashed brick underlines.

### Switches
A switch is a 46 x 24 rectangle (2px radius) with a 1.5px navy outline and a 16px navy square at the left when off; on, it fills navy and the square turns cream and slides right. The label is serif, "What's this?" is a text action. Never a pill toggle.

### Lessons: tools, units, Word Bank, diagnostic
- **Tool strip** sits directly above the level list on the Lessons page: "Search Grammar Guide" and "Take Placement Diagnostic" side by side in a 2-column hairline strip on tablet/desktop (stacking cleanly on phone under 640px). The Lessons hero's half-disc and diagonals rest flush on the strip's full-width top navy rule (1.5px desktop, 1.25px phone) so one continuous horizon serves both. The Hungarian Cultural Exam does not appear anywhere in Lessons (neither here nor on citizenship-track unit pages); it lives only in the Workshop's Exam Preparation section. Open cells with a serif name and a drawn arrow that nudges 4px on hover.
- **Unit page** (a unit on the path opens it): a muted unit number, the serif unit title, the track and lesson count, and the unit's generated mark at the top right. Then the tool rows (Grammar Guide, Word Bank, Oral Roleplay), then "Unit path": a vertical line with a node per lesson (pine when done, a vermilion ring for the one you are on, hollow when ahead), the lesson number, the title, and "Done" or "Continue" beside it.
- **Word Bank:** numbered topics ("What you'll encounter") with a navy rule under each heading, then word and meaning rows; "Add all to a deck" is a text action.
- **Placement diagnostic:** an introduction (format, time, passing mark as label and value rows, one honest note that it is a screener, not a certificate) with a Begin button; the questions reuse the lesson exercise screens; the result names a suggested level with a pass mark per level using the level marks. Pass and close-call marks are shown as counts ("10 of 12"), never as a percentage the item count cannot hit. A close call places one level up and lists up to three topics to review above the tier breakdown; a result never names a level the course has no units for.

### Reference pages (Grammar Guide, lexicon)
- **Topic list:** a large muted serif number, the topic in serif with its one-line description, and a text action "Practise" at the right. A "Search grammar across the whole course" text action follows.
- **Paradigm table:** forms always sit in a table (pronoun in small grey sans, form in serif), a navy rule above the first row, hairlines between rows. Examples follow as serif lines with a muted translation.
- **Level tag:** a small outlined square with the level code (A1 to C1) marks search results and topics.
- **Morphology ladder** (Hungarian Reader lexicon): a word is shown in a sheet split into its parts (stem, plural, possessive, case) as outlined boxes joined by plus signs, each with its meaning beneath.

### Word and story lists
Deck words carry a small status square: hollow ochre for new, half navy for learning, solid pine for mastered, always with the word beside it. Search matches are underlined with a sand highlight; a search with no results says what was searched and offers to clear it.

### Notes, support and states
- **First-time note (pencilled margin note, ROADMAP 161):** frameless italic serif (`var(--muted)`) with a small `×`, never styled like teaching content and never covering content. The annotated target carries a small 8px ochre disc (`var(--ochre)`, "new, waiting for you"). On desktop (`>= 1024px`) with at least 260px free to the right of the column, the note sits in the right margin; otherwise it docks at the bottom on a cream strip (`var(--bg)`) under a 1px hairline with the same ochre disc leading the text, reserving bottom padding on `body`. Disc and note fade in together once (200ms, no pulse, disabled under `prefers-reduced-motion`). The **About Parlour** modal uses open rows on 1px hairlines instead of boxed room cards.
- **Support sheets** (report a problem, back up your progress) follow the sheet pattern. The report sheet names what it is about (story and paragraph).
- **Offline and load-failure states** are full pages with a small hero (a dashed route to a hollow square for offline, a crossed frame for failure), a title, one muted reassurance line (progress is safe) and Try again plus an escape.

### Fields and sheets
Fields are a 1.5px hairline inset box (2px radius), serif text, navy 2px on focus. Checklist items use an 18px square box, navy filled with a cream tick when checked. Sheets sit at the bottom over a page dimmed to 35%, with a 3px navy top rule, a serif title, content, then the actions; cancel is a text action.

### Focus
One treatment app-wide: a 2px vermilion outline with a 2px offset on `:focus-visible`.

### Motion
Durations 120 to 280ms with `cubic-bezier(.16, 1, .3, 1)` for movement; hover fills are 120ms linear. One authored moment per page: the hero accent rising into place (800ms). Under `prefers-reduced-motion` all motion is off.

### Empty and complete states
A title in serif, one muted line, the actions as primary and ghost buttons, and a hero: sand disc and outlined shapes when empty, pine accent when there is nothing left to do.

## Standing rules carried over from the earlier principles doc

These came from `design principles.md` (2026-08-14, now `docs/archive/design-principles-v2.md`), which this file otherwise supersedes.

- **Copy discipline.** Never fabricate quotes or attributions, in mockups, placeholder copy or shipped content. If a design calls for a quote, source and cite a real one, or leave the slot empty.
- **Mockups are visual references only.** Page structure, tab sets and exercise mechanics in any reference mockup are illustrative; defer to each feature's own spec and to the prototype named at the top of this file.
- **The "Lessons" versus "Learn" nav label** (and a possible later rename to "Study") is unsettled and deliberately deferred; don't resolve it as part of an unrelated pass.
- **Shared components worth reusing.** A word-status indicator (see Word and story lists) wherever word familiarity is shown (Reader, Decks, Vocabulary Driller), and the tap-a-word popup (definition, Listen, Add to deck) as one small card.

## Do's and Don'ts

### Do:
- **Do** lead each screen with space, type and at most one dominant geometric gesture.
- **Do** separate rows with hairlines on cream and let cream dominate.
- **Do** give each colour one meaning and back it with a word, mark or shape.
- **Do** use the serif for titles and content, the sans for chrome.
- **Do** keep a dark equivalent for every colour and honour reduced motion.
- **Do** generate unit and story marks from their ids so they stay stable.
- **Do** show grammar forms as tables.
- **Do** hide navigation on focus screens and put the close button at top left.

### Don't:
- **Don't** use mascots, streak flames, confetti or glossy lifted cards.
- **Don't** stack shadowed cards or bolt illustrations onto a dashboard.
- **Don't** add resting shadows, gradients, grain, texture or large radii.
- **Don't** use pill buttons, capsule chips or rounded primary controls.
- **Don't** fill a screen with a navy slab or several colour blocks.
- **Don't** add geometric objects to fill emptiness.
- **Don't** use vermilion, ochre, pine or brick decoratively.
- **Don't** put running state (streaks, counters) in the header.
- **Don't** load webfonts; keep system stacks so the app stays offline-safe.
- **Don't** let a hero, its axes or arcs run under the title or lede.
- **Don't** give labels a background patch to hide a line behind them; keep labels compact so the line passes between them.
