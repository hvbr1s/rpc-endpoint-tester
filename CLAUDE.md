# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

This is an EVM RPC endpoint testing tool used by Fordefi to validate blockchain node compatibility. It tests JSON-RPC methods against various EVM-compatible chains (Ethereum, BSC, SEI, MegaETH, Citrea, etc.) and reports on supported features like EIP-1559, gas pricing, and reward field support.

## Running Tests

The single script `script.ts` is run via `npx tsx script.ts <RPC_URL> [expected_chain_id]`. Pre-configured networks are available as npm scripts:

```bash
npm run eth       # Ethereum
npm run bsc       # BSC
npm run sei       # SEI
npm run megaeth   # MegaETH
npm run citrea    # Citrea
# See package.json "scripts" for all networks
```

There is no build step, linter, or test suite — the project runs TypeScript directly via `tsx`.

## Architecture

- **`script.ts`** — The entire codebase. Contains `RPCTester` class that makes raw HTTP/HTTPS JSON-RPC calls (no ethers.js/web3 dependency) and runs a suite of tests: `eth_chainId`, `eth_blockNumber`, `eth_getBalance`, `eth_feeHistory`, `eth_gasPrice`, `eth_getTransactionByHash`.
- **`test.json`** — Auto-generated output file containing raw JSON-RPC responses from the last run (gitignored).
- **`.env`** — Contains `FORDEFI_EVM_VAULT_ADDRESS` used for balance queries.

## Key Design Decisions

- Uses Node.js native `http`/`https` modules instead of fetch or third-party HTTP clients — this is intentional for low-level control over HTTP version detection and response timing.
- `eth_feeHistory` test auto-detects parameter format: tries hex string first (`'0xa'`), falls back to number (`10`) for chains like TAC that expect numeric params.
- Chain name mapping is hardcoded in `testChainId()` — update this when adding new networks.
- When adding a new network, add both the npm script in `package.json` and the chain ID mapping in `script.ts`.
