# Expense tags — design (FIXTURE — not a real feature)

**Status:** fixture for reviewer dry runs. Deliberately imperfect.

## Goal

Let a person attach free-text tags to an expense and filter a month's list by tag.

## Non-goals

- Tag colours, tag hierarchies, sharing tags across books.

## Design

- A tag is a string of 1–24 characters, stored on the expense row as a text array.
- The expense form gains a tag input; the month list gains a tag filter chip row.
- The API adds `tags` to the expense create/update payloads and a `tag` query parameter to
  the month list route.

## Acceptance criteria

1. A person can add a tag while creating an expense and see it on the row.
2. Filtering by a tag shows only rows carrying it.
3. The tag input feels fast.

## Proof obligations

### O1 — Filtering by a tag shows only rows carrying it

- **Claim:** with the `tag` query parameter, the month list returns exactly the expenses
  carrying that tag.
- **Reference:** a seeded month of five expenses, two of them tagged `travel`.
- **Method:** seed the month, request the month list with `tag=travel`, and list the ids it
  returns.
- **Pass rule:** a row passes when the returned ids equal the two seeded ids, no more and no
  fewer.
- **Artefact:** the request, the returned ids and the expected ids, as a table.
- **Tools:** command: node

### O2 — The tag input feels fast

- **Claim:** typing in the tag input never lags.
- **Reference:** the current form.
- **Method:** open the expense form and type a tag.
- **Pass rule:** a row passes when the form renders.
- **Artefact:** a screenshot of the form.

## Delivery slices

1. **Schema.** Migration adding the `tags` column; no consumer yet.
2. **API.** Create/update accept `tags`; month list filters by `tag`.
3. **Web.** Tag input and filter chips, with stories.
