# WILLSYS Digital Will

WILLSYS is a React, Vite, Express, and Hardhat prototype for creating a blockchain-backed digital will. The app lets a wallet owner choose a will type, upload and hash documents, register assets, allocate beneficiaries, configure execution triggers, and deploy the will contract through MetaMask.

## Tech Stack

- React 19 + TypeScript + Vite
- Tailwind CSS 4
- Express API for document hashing and local will persistence
- Hardhat 3 + Ethers 6
- Solidity smart contracts with OpenZeppelin

## Advanced Security Features

- Security Center with weighted readiness score and deploy-blocking findings
- Valid Ethereum wallet checks for owner, beneficiaries, and contract addresses
- Two-factor deployment approval through wallet signature confirmation
- No-private-key recovery kit export for offline safekeeping
- Immutable-style local audit trail for sensitive planning actions
- Backend rate limiting, strict CORS, request IDs, and security headers
- Upload allowlist for document MIME types and extensions
- SHA-256 document hashing formatted as Solidity `bytes32`
- Atomic local persistence and payload validation for saved will profiles
- API security report endpoint for saved wallet profiles

## Getting Started

Install dependencies:

```bash
npm install
```

Create local environment variables:

```bash
cp .env.example .env
```

Run the document API:

```bash
npm run server
```

Run the frontend:

```bash
npm run dev
```

The frontend defaults to `http://localhost:5173` and the API defaults to `http://localhost:3001`.

## Environment Variables

```bash
VITE_API_URL=http://localhost:3001
VITE_BLOCKCHAIN_NETWORK=localhost
VITE_WILLSYS_ADDRESS=
VITE_ASSET_MANAGER_ADDRESS=
VITE_BENEFICIARY_MANAGER_ADDRESS=
VITE_WILL_TYPE_MANAGER_ADDRESS=
VITE_DIGITAL_WILL_ADDRESS=
PORT=3001
CORS_ORIGIN=http://localhost:5173
```

## Smart Contracts

Compile contracts:

```bash
npm run compile
```

Deploy the main will contract to a local Hardhat node:

```bash
npm run deploy:will
```

Deploy the modular manager contracts:

```bash
npm run deploy:modular
```

After deployment, copy the deployed addresses into `.env`.

## API

- `GET /api/health` checks API health.
- `POST /api/upload-will-documents` accepts document uploads, returns SHA-256 `bytes32` hashes and simulated IPFS URLs.
- `POST /api/save-will` stores a wallet's current will data locally.
- `GET /api/get-will/:address` loads saved will data for a wallet.
- `GET /api/security-report/:address` returns saved security control status for a wallet.

The local persistence file is stored under `server/data/wills.json` and is intentionally ignored by Git.

## Quality Checks

```bash
npm run lint
npm run build
npm run compile
npm run check
```

Generated folders such as `node_modules`, `dist`, `artifacts`, `cache`, `build`, `uploads`, and `server/data` are ignored so the repository stays clean and reproducible.
