## Summary

<!-- What does this change do, and why? -->

Closes #

## Checks

Run the checks for the parts you touched. CI runs the same commands.

**Shared Package** (`packages/scval-display/`)

- [ ] `npm install`
- [ ] `npm run build`
- [ ] `npm test`

**Frontend** (`frontend/`)

- [ ] `npm run format:check`
- [ ] `npm run lint`
- [ ] `npx tsc --noEmit`
- [ ] `npm test`
- [ ] `npm run build`

**Indexer** (`indexer/`)

- [ ] `npm run format:check`
- [ ] `npm run lint`
- [ ] `npx tsc --noEmit`
- [ ] `npx prisma generate`
- [ ] `npm test`
- [ ] `npm run build`

**Contracts** (`contracts/`)

- [ ] `cargo fmt --all -- --check`
- [ ] `cargo clippy --all-targets -- -D warnings`
- [ ] `cargo test`
- [ ] `cargo build --release --target wasm32v1-none`

**Docker** (only if a Dockerfile or `docker-compose.yml` changed)

- [ ] `docker compose config --quiet`

## Notes

<!-- Anything a reviewer should know: screenshots, follow-ups, or things you left out on purpose. -->
