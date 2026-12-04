# Spec Delta

## Purpose

The blog reader must present one truthful, machine-readable article structure to agents and humans, keep fixture posts out of production builds, and match the recorded visual and interaction rules.

## ADDED Requirements

### Requirement: Production builds exclude fixture posts

Production builds MUST NOT contain fixture content. Local and test builds MAY include `tests/fixtures/posts/**` as ordinary content so the reader UI and test suite have deterministic posts.

#### Scenario: Production build

- **WHEN** a build sets `CI`
- **THEN** the content collection contains only `src/content/posts/**`, and the search index, sitemap, WebMCP manifest, and RSS feed contain no fixture slug or body text

#### Scenario: Local fixture display

- **WHEN** a local build renders a fixture post
- **THEN** it uses the ordinary article chrome with no preview label

### Requirement: Article server structure is ordered and scoped

The server-rendered article MUST expose one ordered heading tree from article content only, a stable title anchor, and topic links before the body.

#### Scenario: Agent reads article HTML

- **WHEN** an agent fetches an article page without executing client scripts
- **THEN** the title is the first heading and has an `id`, topics precede the body, and dialog chrome is absent from the article outline

#### Scenario: Manifest sections

- **WHEN** the WebMCP manifest is generated
- **THEN** its section headings are taken only from article content

### Requirement: WebMCP navigation fails closed

The system MUST NOT navigate an agent when the browser confirmation hook is unavailable.

#### Scenario: Missing confirmation hook

- **WHEN** a WebMCP navigation tool is called and `requestUserInteraction` is absent
- **THEN** no navigation occurs and the tool returns a cancelled result with a Chinese message

#### Scenario: Confirmation declined

- **WHEN** the confirmation hook is present and the user declines
- **THEN** no navigation occurs

### Requirement: Wide code is keyboard-scrollable

The system MUST render wide code in a labeled region that keyboard users can scroll.

#### Scenario: Long code line

- **WHEN** an article contains a code line wider than its column
- **THEN** the code region is focusable, named in Simplified Chinese, and horizontally scrollable without page overflow

### Requirement: Outline supports keyboard dismissal and clean drag state

The outline MUST close on Escape and MUST NOT let a completed drag suppress the next click.

#### Scenario: Escape in outline

- **WHEN** focus is inside the outline panel and Escape is pressed
- **THEN** the panel closes and focus returns to the toggle

#### Scenario: Drag ends away from toggle

- **WHEN** a drag ends away from the toggle or the window loses focus
- **THEN** click suppression and active pointer state are cleared

### Requirement: Focus indicators are uniform

Every interactive control MUST show a 2px outline at 3px offset when keyboard-focused.

#### Scenario: Focused code control

- **WHEN** the copy control or table scroll region receives keyboard focus
- **THEN** its outline is 2px wide with a 3px offset

### Requirement: Code controls use fixed light ink

Code block controls and their boundaries MUST use fixed light ink on the dark code surface in both themes.

#### Scenario: Light theme code controls

- **WHEN** a code block is rendered in the light theme
- **THEN** its language badge and copy control use `#e1e4e8` ink on the dark surface

#### Scenario: Code control boundary

- **WHEN** a code block is rendered in either theme
- **THEN** the language badge and copy control boundaries are solid `#e1e4e8` lines with at least 8:1 contrast against the dark code surface

#### Scenario: Code control placement

- **WHEN** a short code block is rendered in a wide viewport
- **THEN** the block shrinks to its code width and its language badge and copy control align with the code end at the upper right

### Requirement: Reader typography follows the recorded scale

Article section headings MUST use the headline token, and reader surfaces MUST use only the seven recorded type sizes.

#### Scenario: Article section heading

- **WHEN** an article section heading is rendered
- **THEN** it uses the recorded headline size and line height

#### Scenario: Narrow viewport

- **WHEN** the viewport is 20rem wide
- **THEN** the page does not set a minimum width that causes horizontal overflow

### Requirement: Theme tokens match DESIGN.md

Dark theme primary foreground and accent MUST use the values recorded in `DESIGN.md`.

#### Scenario: Dark theme token

- **WHEN** the dark theme is active
- **THEN** primary foreground and accent match `DESIGN.md`

### Requirement: Header controls share one hover language

Header text links MUST use the same quiet-button accent wash as the theme and search controls.

#### Scenario: Header link hover

- **WHEN** a header navigation link is hovered or keyboard-focused
- **THEN** it receives the same accent wash as the theme and search controls

### Requirement: Transient pointer state is cancelled cleanly

Fallback dialog outside-press state MUST clear on pointer cancellation or focus loss.

#### Scenario: Cancelled outside press

- **WHEN** an outside pointer press is cancelled or the window loses focus
- **THEN** the pressed-outside flag is cleared
