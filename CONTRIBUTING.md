# Contributing to Prism

Thank you for helping build better Stellar tooling!

## How to Contribute

1. Fork the repository
2. Create a feature branch: `git checkout -b feat/your-feature`
3. Commit your changes: `git commit -m "feat: your feature"`
4. Push and open a Pull Request

## Areas to Contribute

- New explorer views (contract state, event logs, storage)
- Indexer improvements in `indexer/src/`
- UI components and design
- RPC integration and data parsing
- Tests and documentation

## Project Structure

| Directory    | Description                         |
| ------------ | ----------------------------------- |
| `frontend/`  | Next.js explorer UI                 |
| `indexer/`   | Event indexer (TypeScript + Prisma) |
| `contracts/` | Soroban smart contracts (Rust)      |

## Prerequisites

- Node.js 20 (matches CI)
- npm
- Rust toolchain from `contracts/rust-toolchain.toml` (for contract work)

## Commands

### Shared package (`packages/scval-display/`)

CI builds and tests this package before the frontend and indexer checks.

```bash
cd packages/scval-display
npm ci
npm run build
npm test
```

### Frontend (`frontend/`)

```bash
cd frontend
npm ci
npm run dev        # Start dev server
npm run format:check
npx tsc --noEmit
npm run lint
npm run test:coverage
npm run build
npx playwright install --with-deps chromium
npm run e2e
```

### Indexer (`indexer/`)

```bash
cd indexer
npm ci
npm run dev             # Start indexer in watch mode
npm run format:check
npx prisma generate
npx tsc --noEmit
npm run lint
npm run test:coverage
npm run build
npm run prisma:migrate  # Run database migrations
npm run start           # Run compiled output
```

### Contracts (`contracts/`)

```bash
cd contracts
cargo build         # Build contracts
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo build --release --target wasm32v1-none
```

## Code Style

Run the checks for the package you changed before submitting. CI runs the same commands (`format:check`, `tsc --noEmit`, lint, coverage tests, and build for frontend/indexer; `cargo fmt --check`, `cargo clippy -D warnings`, tests, and a release wasm build for contracts).

## Issues

Check open issues for tasks labeled `good first issue` or `help wanted`.
