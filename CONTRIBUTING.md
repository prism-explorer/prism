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

| Directory                 | Description                                          |
| ------------------------- | ---------------------------------------------------- |
| `frontend/`               | Next.js explorer UI                                  |
| `indexer/`                | Event indexer (TypeScript + Prisma)                  |
| `contracts/`              | Soroban smart contracts (Rust)                       |
| `packages/scval-display/` | ScVal display helpers shared by frontend and indexer |

## Commands

Both `frontend/` and `indexer/` depend on `@prism/scval-display` from
`packages/scval-display/` through a `file:` dependency, and its entry point is
the built `dist/index.js`. The package's `prepare` script installs its dev
dependencies and builds `dist/` automatically on `npm install`, so on a fresh
clone the commands below work as shown with no separate build step.

If you install with `--ignore-scripts`, or after editing
`packages/scval-display/src/`, build the package and refresh the copy in the
app's `node_modules` manually (both apps set `install-links=true`, so the copy
is a snapshot taken at install time):

```bash
cd packages/scval-display
npm ci
npm run build
cd ../../frontend   # or ../../indexer
npm install
```

### Frontend (`frontend/`)

```bash
cd frontend
npm install
npm run dev        # Start dev server
npm run lint       # Run linter
npm run test       # Run tests
npm run build      # Production build
```

### Indexer (`indexer/`)

```bash
cd indexer
npm install
npm run dev             # Start indexer in watch mode
npm run test            # Run tests
npm run prisma:generate # Generate Prisma client
npm run prisma:migrate  # Run database migrations
npm run build           # Compile TypeScript
npm run start           # Run compiled output
```

### Contracts (`contracts/`)

```bash
cd contracts
cargo build         # Build contracts
cargo test          # Run contract tests
```

## Code Style

Run the linter before submitting:

```bash
cd frontend && npm run lint
```

## Issues

Check open issues for tasks labeled `good first issue` or `help wanted`.
