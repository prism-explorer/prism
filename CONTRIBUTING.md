# Contributing to Prism

Thank you for helping build better Stellar tooling!

## Prerequisites

- Node.js 20 (see `.nvmrc`)
- Rust toolchain (for contract contributions)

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

| Directory      | Description                                |
| -------------- | ------------------------------------------ |
| `frontend/`    | Next.js explorer UI                        |
| `indexer/`     | Event indexer (TypeScript + Prisma)        |
| `contracts/`   | Soroban smart contracts (Rust)             |
| `packages/`    | Shared packages, including `scval-display` |

## Running Checks Locally

Before submitting a pull request, run all the checks that CI runs for the components you touched:

### Shared Package (`packages/scval-display/`)

```bash
cd packages/scval-display
npm install
npm run build      # Build the package
npm test           # Run tests
```

### Frontend (`frontend/`)

```bash
cd frontend
npm install
npm run format:check  # Check code formatting
npm run lint          # Run linter
npx tsc --noEmit      # Type check
npm test              # Run tests
npm run build         # Production build
```

### Indexer (`indexer/`)

```bash
cd indexer
npm install
npm run format:check      # Check code formatting
npm run lint              # Run linter
npx tsc --noEmit          # Type check
npx prisma generate       # Generate Prisma client
npm test                  # Run tests
npm run build             # Compile TypeScript
```

### Contracts (`contracts/`)

```bash
cd contracts
cargo fmt --all -- --check    # Check code formatting
cargo clippy --all-targets -- -D warnings  # Lint
cargo test                    # Run tests
cargo build --release --target wasm32v1-none  # Build WASM
```

## Docker Compose

If you modified `docker-compose.yml` or a Dockerfile:

```bash
docker compose config --quiet
```

## Issues

Check open issues for tasks labeled `good first issue` or `help wanted`.
