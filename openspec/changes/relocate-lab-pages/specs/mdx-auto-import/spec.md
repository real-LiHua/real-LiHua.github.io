# Spec Delta

## Purpose

The MDX auto-import demo page lives under `/lab/` so default guidance scans
cover it.

## ADDED Requirements

### Requirement: Auto-import demo page route

The labeled MDX demo page MUST be served at `/lab/auto-import/` with a
`prerender` export, rendering an auto-imported icon without an import
statement.

#### Scenario: Visitor opens the demo page

- **WHEN** a visitor opens `/lab/auto-import/`
- **THEN** the page renders the icon glyph without explicit imports
