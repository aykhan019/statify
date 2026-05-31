# Contributing to Statify

This document is the operating manual for the team working on Statify.

## Read first

- `docs/adr/`, architectural decisions and rationale.
- `DESIGN.md`, the design system and token layer.

## Branching

- `main`, protected. Only merged from `dev` via PR. CI must be green.
- `dev`, integration branch. Protected. CI must be green.
- Feature branches: `feat/<short-desc>`, `fix/<short-desc>`, `chore/<short-desc>`, `docs/<short-desc>`, `refactor/<short-desc>`, `test/<short-desc>`. Branched from `dev`, merged back via PR.
- Hotfixes: branched from `main`, merged into `main` and back-merged into `dev`.

## Commits

Conventional Commits, enforced by commitlint in the `commit-msg` hook.

```
<type>(<scope>): <subject>

[optional body]

[optional footer]
```

Types: `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `perf`, `ci`, `build`, `style`.

Scope examples: `auth`, `api`, `web`, `db`, `shared`, `ci`, `docs`.

Subject: imperative mood, lower case, no trailing period, under 72 chars.

## Pull Requests

- Open against `dev` for features and fixes.
- Use the PR template (`.github/pull_request_template.md`).
- Include a screenshot or short clip for any UI change.
- Note DB migrations explicitly: a PR that adds a Prisma migration must list it.
- CI must pass before merge.

## Code standards

- TypeScript strict mode everywhere.
- ESLint and Prettier are enforced; CI fails on lint errors.
- File size soft cap: 300 lines. Hard cap: 500.
- Cyclomatic complexity per function: max 10.
- Naming: PascalCase for types and React components, camelCase for variables and functions, SCREAMING_SNAKE_CASE for constants, kebab-case for files except React components (PascalCase.tsx).
- No `process.env.X` access outside the config module.

## Testing

- Unit tests: Vitest. Pure functions and services with mocked repositories.
- Integration tests: Vitest + Testcontainers, real Postgres.
- API end-to-end: Vitest + Supertest, full Nest app, real DB.
- Frontend end-to-end: Playwright, smoke suite on `main` and on `dev` PRs labelled `e2e`.

## Security

- Never commit secrets. Use `.env.local` for personal overrides; it is gitignored.
- Validate every controller input through Zod.
- Use Prisma's parameterized queries. Raw queries use the `$queryRaw` tag, never `$queryRawUnsafe`.
