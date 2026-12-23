# Spec Delta

## ADDED Requirements

### Requirement: Article pages show two comment sources

Each article page (`/posts/<slug>/`) MUST render a comment section that contains
two clearly labeled sources: GitHub Discussions via giscus, and Telegram via
tgcloud. The section MUST NOT merge sources into one data stream.

#### Scenario: Reader opens an article

- **WHEN** a visitor opens an article page
- **THEN** a comment section is visible after the article content with separate
  labels for GitHub and Telegram comments

#### Scenario: GitHub comments load through giscus

- **WHEN** the giscus component initializes for an article
- **THEN** it uses the configured public repo/category and `mapping="pathname"`
  for that article pathname

### Requirement: Telegram comments are listed by article

The tgcloud `commentsList` endpoint MUST return Telegram comments for a given
article slug in chronological order.

#### Scenario: Comments exist

- **WHEN** `commentsList` is called with a valid article slug that has comments
- **THEN** it returns `{ items: [...] }` containing those comments with id,
  nickname, body, and createdAt

#### Scenario: No comments

- **WHEN** `commentsList` is called with a valid article slug that has no
  comments
- **THEN** it returns `{ items: [] }`

#### Scenario: Invalid slug

- **WHEN** `commentsList` is called with a missing or invalid slug
- **THEN** it returns a stable input error and no comments

### Requirement: Telegram comment creation requires verified initData

The tgcloud `commentsAdd` endpoint MUST create a Telegram comment only when the
request has verified Telegram `initData` with a user identity. It MUST NOT trust
client-supplied user id or nickname.

#### Scenario: Verified Telegram user posts a comment

- **WHEN** `commentsAdd` is called with a valid slug/body and `ctx.initData.user`
  contains a numeric id
- **THEN** the comment is stored with the verified Telegram user id and derived
  nickname and the endpoint returns the created item

#### Scenario: Missing Telegram identity

- **WHEN** `commentsAdd` is called without verified `ctx.initData.user`
- **THEN** it rejects the request with a stable no-user error and stores nothing

#### Scenario: Invalid body

- **WHEN** `commentsAdd` is called with an empty or oversized body
- **THEN** it rejects the request with a stable input error and stores nothing

### Requirement: Telegram comment UI is truthful about environment

The Telegram comment UI MUST only offer write actions when Telegram Mini App
identity is available. In non-Mini-App environments it MUST show a truthful
message instead of a broken write/read action.

#### Scenario: Inside Telegram Mini App

- **WHEN** the page runs inside Telegram with usable initData/Serverless API
- **THEN** the user can load and submit Telegram comments and see the new
  comment appear in the list

#### Scenario: Outside Telegram Mini App

- **WHEN** the page runs in a regular browser without Telegram Mini App context
- **THEN** the Telegram write control is unavailable and the UI explains that
  Telegram comments are available in the Telegram Mini App

### Requirement: Comment content is rendered as text

User-provided Telegram nickname/body content MUST be rendered as text, not HTML.

#### Scenario: Body contains markup

- **WHEN** a Telegram comment body contains HTML-like markup
- **THEN** the markup is displayed literally and no script/element injection occurs
