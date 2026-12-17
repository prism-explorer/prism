#!/usr/bin/env bash
set -euo pipefail

SOURCE_ACCOUNT="${SOURCE_ACCOUNT:-prism-showcase}"
NETWORK="${NETWORK:-testnet}"
PRISM_URL="${PRISM_URL:-https://prism-gules.vercel.app}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! stellar keys address "$SOURCE_ACCOUNT" >/dev/null 2>&1; then
  echo "Creating and funding Stellar identity '$SOURCE_ACCOUNT' on $NETWORK..."
  stellar keys generate --global "$SOURCE_ACCOUNT" --network "$NETWORK" --fund
fi

ADMIN_ADDRESS="$(stellar keys address "$SOURCE_ACCOUNT")"

echo "Building the contracts..."
stellar contract build

echo "Uploading the showcase contract..."
WASM_HASH="$(stellar contract upload \
  --wasm target/wasm32v1-none/release/prism_showcase.wasm \
  --source "$SOURCE_ACCOUNT" \
  --network "$NETWORK")"

echo "Deploying the factory contract..."
FACTORY_ID="$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/prism_factory.wasm \
  --source "$SOURCE_ACCOUNT" \
  --network "$NETWORK")"

# The factory derives the showcase address from its own address and this
# salt, so a fixed salt is fine: each run deploys a fresh factory.
echo "Deploying the showcase contract through the factory..."
CONTRACT_ID="$(stellar contract invoke --id "$FACTORY_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- deploy --wasm-hash "$WASM_HASH" --salt 0000000000000000000000000000000000000000000000000000000000000000)"

echo "Initializing and generating sample activity..."
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- init --admin "$ADMIN_ADDRESS"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- bump --by 7
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- put_note --author "$ADMIN_ADDRESS" --name hello --body "first revision"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- store_collections --values '[1,2,3]' --labels '{"environment":"testnet","purpose":"showcase"}'
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- tally --amounts '[10,20,12]'
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- start_session --who "$ADMIN_ADDRESS" --ledgers 200

echo "Deploying companion caller contract..."
CALLER_ID="$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/prism_caller.wasm \
  --source "$SOURCE_ACCOUNT" \
  --network "$NETWORK")"

# Exercise a nested invocation and an auth-protected nested note write.
stellar contract invoke --id "$CALLER_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- bump_showcase --showcase "$CONTRACT_ID" --by 3
stellar contract invoke --id "$CALLER_ID" --source "$SOURCE_ACCOUNT" --network "$NETWORK" \
  -- write_showcase_note --showcase "$CONTRACT_ID" --author "$ADMIN_ADDRESS" --name nested --body "written via caller"

echo "Caller contract ID: $CALLER_ID"
echo "Factory contract ID: $FACTORY_ID"

echo
echo "Factory-deployed contract ID: $CONTRACT_ID"
echo "Prism URL: ${PRISM_URL%/}/contract/$CONTRACT_ID"
