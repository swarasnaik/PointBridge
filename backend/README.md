# Point Bridge Backend

**Earn Anywhere. Redeem Everywhere.**

Point Bridge is a loyalty-points system that connects independent local shops. A customer who spends INR 500 at Cafe A earns 25 points (the rule is INR 20 = 1 point, rounded down) and can redeem them at Restaurant B. The Ethereum smart contract (written by the contract teammate) is the source of truth for points when the backend runs in `sepolia` mode.

> **Points are loyalty accounting units.** They are not cash, not a transferable cryptocurrency, and not a bank balance.

This README covers the Node.js/Express backend, which is the MySQL and integration layer. The contract is a separate teammate's deliverable. The React frontend is also separate.

---

## Contents

1. [Features](#features)
2. [Technology stack](#technology-stack)
3. [Architecture](#architecture)
4. [Folder structure](#folder-structure)
5. [Responsibilities](#responsibilities)
6. [Setup on macOS](#setup-on-macos)
7. [Environment variables](#environment-variables)
8. [Running the backend](#running-the-backend)
9. [API reference](#api-reference)
10. [Sample requests (curl)](#sample-requests-curl)
11. [Database schema](#database-schema)
12. [Blockchain integration workflow](#blockchain-integration-workflow)
13. [Testing](#testing)
14. [Security considerations](#security-considerations)
15. [Known limitations](#known-limitations)
16. [Team integration checklist](#team-integration-checklist)
17. [Troubleshooting](#troubleshooting)

---

## Features

- **Shops:** list approved shops, view one shop, register a shop (admin), approve a shop (admin). Each shop gets its own API key, shown once.
- **Purchases:** a shop records a bill, which creates no points. The shop validates it. An admin awards points. Repeated requests are idempotent, and a purchase can earn points only once.
- **Points:** earning rule INR 20 = 1 point, so `points = floor(rupees / 20)`. Examples: INR 100 = 5, INR 200 = 10, INR 500 = 25, INR 1,000 = 50. Calculated in integer paise, leftover amounts rounded down, and computed by the backend only.
- **Balances:** read from the contract in `sepolia` mode. In `mock` mode they are clearly labelled SIMULATED.
- **Rewards:** shops publish rewards. Customers redeem them, with proof of wallet ownership. Shops mark them fulfilled.
- **History:** confirmed history from contract events, plus pending items that are labelled as database records.
- **Two modes:** `mock` for local development without a contract, and `sepolia` for real testnet transactions. Mock mode never claims a transaction was mined.

## Technology stack

| Concern | Choice |
|---|---|
| Runtime | Node.js 20+ (JavaScript, CommonJS) |
| HTTP | Express 4 |
| Database | MySQL 8 via `mysql2` (promise API, parameterized queries) |
| Blockchain | `ethers` v6 (`JsonRpcProvider`, `Contract`, `Wallet`, `verifyMessage`) |
| Config | `dotenv` |
| CORS / security | `cors`, `helmet`, `express-rate-limit` |
| Validation | `express-validator` |
| Tests | Jest and Supertest |

No Redis, Docker, TypeScript, or microservices are used. None were needed.

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        FE[React frontend<br/>customers]
        SHOP[Shop POS / shop page<br/>X-Shop-Api-Key]
        ADM[Admin tool<br/>X-Admin-Api-Key]
        MM[MetaMask<br/>customer wallet]
    end

    subgraph Backend [Node.js backend - Express]
        R[Routes] --> C[Controllers]
        C --> S[Services]
        S --> L[ledgerService<br/>mode switch]
        L -->|sepolia| BC[blockchainService]
        L -->|mock| SIM[simulated records]
    end

    DB[(MySQL<br/>shops, purchases,<br/>rewards, redemptions,<br/>transaction_records)]
    SC[PointBridge contract<br/>Sepolia]

    FE -->|public reads| R
    SHOP --> R
    ADM --> R
    FE -.signs redeem tx.-> MM
    MM -->|redeemPoints| SC
    S --> DB
    BC -->|balanceOf, issuePoints, events| SC
    BC -->|receipt check| SC
```

## Folder structure

```
backend/
├── src/
│   ├── config/
│   │   ├── env.js              # reads all env vars once; validateConfig()
│   │   ├── db.js               # MySQL pool, query/run, transactions and named locks
│   │   ├── blockchain.js       # provider, contract objects, ABI checks
│   │   └── contractAdapter.js  # THE ONLY file that knows the contract's function/event names
│   ├── routes/                 # URL → middleware → controller
│   ├── controllers/            # read request, call service, send response
│   ├── services/
│   │   ├── shopService.js
│   │   ├── purchaseService.js  # purchases, validation, awarding (duplicate-safe)
│   │   ├── rewardService.js    # rewards, redemption, fulfilment
│   │   ├── ledgerService.js    # balances/issuance/history: sepolia OR mock
│   │   └── blockchainService.js# the only file that calls the contract
│   ├── middleware/
│   │   ├── authMiddleware.js   # requireAdmin, requireShop, requireShopOrAdmin
│   │   ├── validateRequest.js  # express-validator results → 400
│   │   ├── validators.js       # shared rules (addresses, ids, INR amounts)
│   │   └── errorHandler.js     # one JSON error format, no stack traces
│   ├── utils/
│   │   ├── ApiError.js, response.js, asyncHandler.js
│   │   ├── money.js            # INR string ↔ integer paise
│   │   ├── pointsCalculator.js # earning rule and redemption-value rule
│   │   └── ethAddress.js       # checksum validation
│   ├── app.js                  # Express setup (importable by tests)
│   └── server.js               # startup checks, then listen
├── database/
│   ├── schema.sql              # tables, keys, constraints
│   └── seed.sql                # optional demo shops and rewards
├── contracts/
│   └── PointBridge.abi.json    # placeholder "[]" until the teammate's ABI arrives
├── tests/
│   ├── setup/testEnv.js        # safe test environment variables
│   ├── helpers/fakeDb.js       # fake database for API tests (no MySQL needed)
│   ├── unit/                   # pure logic and config checks
│   ├── api/                    # HTTP tests with the database faked
│   └── chain/                  # needs a deployed contract (skipped by default)
├── docs/frontend-api-example.js# fetch-based client functions for the React team
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

> Why `ledgerService.js` and `rewardService.js` were added: the brief listed three services. `ledgerService` holds the one mode switch, so the points rules are not duplicated across features. `rewardService` keeps redemption separate from purchase logic.

## Responsibilities

| Component | Owns | Does not own |
|---|---|---|
| **Frontend (React)** | Screens, MetaMask connection, customer redemption signature or transaction | Keys, balances as truth, purchase creation |
| **Backend (this project)** | Shops, purchase records, validation status, award orchestration, reward catalogue, redemption verification, API for the frontend | Final points balance in `sepolia` mode, customer private keys |
| **MySQL** | Application records: shops, purchases, reward catalogue, redemptions, pending states, mock records | Authoritative points in `sepolia` mode |
| **Smart contract** | Points balance, issuance rules, redemption deduction, events | Shop names, bills, reward delivery |

**Information that belongs in MySQL:** bills and their status, shop profiles, reward descriptions, redemption and fulfilment status, pending transaction hashes, and mock records.

**Information that must be verified on Ethereum:** the points balance, whether points were issued, whether points were deducted, and whether a redemption transaction really happened.

**Why MySQL transactions cannot undo a confirmed Ethereum transaction:** a database rollback only reverts MySQL rows. Once a transaction is mined, it stays on-chain. The backend therefore writes `PENDING` first, sends the transaction, waits, and then records `CONFIRMED` or `FAILED`. It never assumes a rollback can reverse a chain write.

## Setup on macOS

### 1. Check what is installed

```bash
node -v        # need v20 or newer
npm -v
mysql --version
```

If you see `command not found: node`, install it. The easiest route is Homebrew:

```bash
# Install Homebrew first if needed: https://brew.sh
brew install node mysql
brew services start mysql      # starts MySQL in the background
```

Or download Node LTS from <https://nodejs.org> and MySQL Community Server from <https://dev.mysql.com/downloads/mysql/>.

Set a MySQL password if you have none:

```bash
mysql -u root          # if this opens a prompt, run:
# ALTER USER 'root'@'localhost' IDENTIFIED BY 'choose_a_password';
# exit
```

### 2. Install dependencies

```bash
cd /Users/sandesh/Documents/Swarawork/PointBridge/backend
npm install
```

### 3. Create the database

```bash
mysql -u root -p < database/schema.sql
mysql -u root -p point_bridge < database/seed.sql     # optional demo data
```

The schema creates the database `point_bridge`. Keep that name, or change `DB_NAME` to match.

### 4. Configure `.env`

```bash
cp .env.example .env
```

Edit `.env`:

- Set `DB_USER` and `DB_PASSWORD`.
- Generate an admin key and paste it into `ADMIN_API_KEY`:

```bash
openssl rand -hex 32
```

Keep `BLOCKCHAIN_MODE=mock` until the contract is deployed. **Never commit `.env`.** It is listed in `.gitignore`.

### 5. Start the server

```bash
npm start            # or: npm run dev   (restarts on file changes)
```

You should see:

```
BLOCKCHAIN MODE: mock. Points and redemptions are SIMULATED in MySQL...
Point Bridge backend listening on http://localhost:5000
```

Check it:

```bash
curl http://localhost:5000/api/health
```

## Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `PORT` | no | `5000` | HTTP port |
| `NODE_ENV` | no | `development` | `production` hides error details in logs |
| `FRONTEND_URL` | no | `http://localhost:5173` | Comma-separated CORS allow-list |
| `DB_HOST`, `DB_PORT` | no | `localhost`, `3306` | MySQL location |
| `DB_USER`, `DB_PASSWORD` | yes (user) | - | MySQL credentials |
| `DB_NAME` | no | `point_bridge` | Database name |
| `BLOCKCHAIN_MODE` | no | `mock` | `mock` or `sepolia` |
| `ETHEREUM_NETWORK` | no | `sepolia` | Must be `sepolia` |
| `SEPOLIA_RPC_URL` | sepolia only | - | JSON-RPC endpoint (Alchemy, Infura, or similar) |
| `POINT_BRIDGE_CONTRACT_ADDRESS` | sepolia only | - | Deployed contract address |
| `ISSUER_PRIVATE_KEY` | only to award points on-chain | - | Testnet-only key for the issuer wallet |
| `TX_CONFIRMATIONS` | no | `1` | Confirmations to wait for |
| `CONTRACT_START_BLOCK` | no | `0` | Block where the contract was deployed (speeds up history) |
| `CONTRACT_ABI_PATH` | no | `contracts/PointBridge.abi.json` | ABI location override |
| `ADMIN_API_KEY` | yes | - | At least 16 characters. Admin endpoints are disabled without it. |
| `POINTS_EARN_SPEND_PAISE` | no | `2000` | Earning rule: paise spent per unit (2000 = INR 20) |
| `POINTS_EARN_POINTS` | no | `1` | Points per unit |
| `REDEMPTION_VALUE_PAISE_PER_POINT` | no | `100` | Informational value of a point (100 = INR 1) |
| `RATE_LIMIT_MAX` | no | `300` | Requests per 15 minutes per IP on `/api` |

**Startup checks:** the server refuses to start if a required variable is missing, and the error lists the variable names only. In `sepolia` mode it also checks that the ABI file contains the expected functions and events.

**Shop keys are not an environment variable.** The brief suggested `SHOP_API_KEY`, but one shared key cannot tell which shop is acting. Each shop gets its own key when it is registered, so `SHOP_API_KEY` was removed.

## Running the backend

| Command | What it does |
|---|---|
| `npm start` | Start the server |
| `npm run dev` | Start and restart on file changes |
| `npm test` | Run all tests that do not need the network |
| `npm run test:unit` | Pure logic and config tests |
| `npm run test:api` | HTTP tests with a fake database |
| `npm run test:chain` | Sepolia tests (needs a deployed contract, see below) |

## API reference

All responses use one format:

```json
{ "success": true,  "message": "Purchase recorded", "data": { } }
{ "success": false, "message": "Validation failed", "details": [ { "field": "amountInr", "message": "..." } ] }
```

**Access levels:** `PUBLIC` needs no header. `SHOP` needs `X-Shop-Api-Key`, and the shop must be APPROVED for write actions. `ADMIN` needs `X-Admin-Api-Key`.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | PUBLIC | Health and database check |
| GET | `/api/shops` | PUBLIC | List approved shops (optional `?category=`) |
| GET | `/api/shops/:id` | PUBLIC | One approved shop |
| POST | `/api/shops` | ADMIN | Register a shop. Returns its API key once. |
| POST | `/api/shops/:id/approve` | ADMIN | Approve a registered shop |
| POST | `/api/purchases` | SHOP | Record a bill. No points are created. |
| GET | `/api/purchases/:id` | SHOP (owner) or ADMIN | View a purchase |
| POST | `/api/purchases/:id/validate` | SHOP (owner) | Confirm the bill (simulated) |
| POST | `/api/purchases/:id/award-points` | ADMIN | Issue points for a validated purchase |
| GET | `/api/points/:walletAddress` | PUBLIC | Points balance (read-only) |
| GET | `/api/rewards` | PUBLIC | Active rewards (optional `?shopId=`) |
| POST | `/api/rewards` | SHOP or ADMIN | Create a reward (admins must pass `shopId`) |
| POST | `/api/rewards/:id/redeem` | PUBLIC, proven by the customer | Redeem a reward (see below) |
| POST | `/api/rewards/redemptions/:id/fulfill` | SHOP (owner) | Mark a redemption as handed over |
| GET | `/api/transactions/:walletAddress` | PUBLIC | History (optional `?limit=1..100`) |

### Request and response details

**POST /api/shops** (ADMIN)
```json
{ "name": "Cafe A", "category": "Cafe", "contactEmail": "cafe@example.com", "walletAddress": "0x..." }
```
→ `201` with `data.shop` (status `PENDING`) and `data.apiKey` (shown once).

**POST /api/purchases** (SHOP)
```json
{ "externalReference": "BILL-1001", "customerWalletAddress": "0x...", "amountInr": "500" }
```
→ `201` with `data.purchase` (status `PENDING_VALIDATION`, `pointsCalculated: 25` for INR 500). Any `points` or `pointsCalculated` field sent in the request is ignored; the backend calculates points from `amountInr` only. Sending the same `externalReference` again returns `200` with the existing purchase. The same reference with a different amount returns `409`.

**POST /api/purchases/:id/validate** (SHOP owner) → `200`, status `VALIDATED`.

**POST /api/purchases/:id/award-points** (ADMIN)

| Mode | Result |
|---|---|
| mock | `200`, `state: "SIMULATED"`, `txHash: null`, status `POINTS_ISSUED` |
| sepolia, confirmed | `200`, `state: "CONFIRMED"`, `txHash` set |
| sepolia, not mined yet | `202`, `state: "PENDING"`. Call again later. |
| sepolia, reverted | `502`, purchase becomes `FAILED` |

**GET /api/points/:walletAddress** → `data.points`, `data.authoritative` (`true` only on Sepolia), `data.source`, `data.note`.

**POST /api/rewards/:id/redeem**

*Sepolia mode:* the customer calls `redeemPoints` in MetaMask, then sends the transaction hash.
```json
{ "customerWalletAddress": "0x...", "txHash": "0x..." }
```
The backend checks the receipt. It confirms that the transaction succeeded, was sent from that wallet to the contract, and emitted `PointsRedeemed` for this reward and amount. Returns `201` when confirmed, `202` if still pending (send the same hash again), or `400` if the chain rejects it.

*Mock mode:* the customer signs a message with MetaMask. The text must match this format exactly:
```
Point Bridge redemption request
Reward: 1
Wallet: 0x...
Timestamp: 2026-11-01T10:00:00.000Z
```
```json
{ "customerWalletAddress": "0x...", "signedMessage": "<the text above>", "signature": "0x..." }
```
The timestamp must be within 10 minutes. Each signature can be used once. The response includes `"simulated": true`.

**Common error codes:** `400` validation or business rule (for example `Insufficient points for this reward`, with `details.availablePoints` and `details.requiredPoints`), `401` missing key or signature, `403` invalid key or shop not approved, `404` not found (also used when a shop asks about someone else's purchase), `409` duplicate or wrong state, `502` blockchain failure, `503` blockchain not configured.

## Sample requests (curl)

Set these once in your terminal:

```bash
export API=http://localhost:5000/api
export ADMIN_KEY="paste-your-ADMIN_API_KEY-here"
export WALLET=0x2222222222222222222222222222222222222222
```

```bash
# Health
curl -s $API/health | python3 -m json.tool

# Public shop list
curl -s $API/shops

# Register a shop (admin). Save the returned apiKey.
curl -s -X POST $API/shops \
  -H "Content-Type: application/json" -H "X-Admin-Api-Key: $ADMIN_KEY" \
  -d '{"name":"Cafe A","category":"Cafe","walletAddress":"0x1111111111111111111111111111111111111111"}'

# Approve it (replace 3 with the shop id)
curl -s -X POST $API/shops/3/approve -H "X-Admin-Api-Key: $ADMIN_KEY"

# Record a purchase as the shop (replace SHOP_KEY)
curl -s -X POST $API/purchases \
  -H "Content-Type: application/json" -H "X-Shop-Api-Key: SHOP_KEY" \
  -d "{\"externalReference\":\"BILL-1001\",\"customerWalletAddress\":\"$WALLET\",\"amountInr\":\"500\"}"

# Validate it (replace 7 with the purchase id)
curl -s -X POST $API/purchases/7/validate -H "X-Shop-Api-Key: SHOP_KEY"

# Award points (admin)
curl -s -X POST $API/purchases/7/award-points -H "X-Admin-Api-Key: $ADMIN_KEY"

# Balance and history
curl -s $API/points/$WALLET
curl -s "$API/transactions/$WALLET?limit=20"

# Invalid amount (expect 400)
curl -s -X POST $API/purchases -H "Content-Type: application/json" -H "X-Shop-Api-Key: SHOP_KEY" \
  -d "{\"externalReference\":\"BAD\",\"customerWalletAddress\":\"$WALLET\",\"amountInr\":\"-5\"}"
```

**Postman:** create an environment with `API` and `ADMIN_KEY`. Add the headers `X-Admin-Api-Key` or `X-Shop-Api-Key` where needed.

## Database schema

| Table | Holds | Key constraints |
|---|---|---|
| `shops` | Shop profile, wallet, hashed API key, status | UNIQUE name, wallet, api_key_hash |
| `purchases` | Bill, amount in paise, points calculated, status | UNIQUE purchase_reference; UNIQUE (shop_id, external_reference); CHECK amount > 0 |
| `point_awards` | One row per purchase that earned points | **UNIQUE purchase_id** (no double award); UNIQUE tx_hash |
| `rewards` | Reward catalogue per shop | CHECK points > 0; FK shop |
| `redemptions` | Customer redemption, status, tx hash or signature proof | UNIQUE tx_hash; UNIQUE proof_ref (no signature replay) |
| `transaction_records` | Application ledger for history and mock balances | UNIQUE (record_type, reference) |

Money is stored as integer paise (`BIGINT`). Ethereum addresses are `CHAR(42)`. Transaction hashes are `VARCHAR(80)`.

**Duplicate-award protection in layers:**
1. `UPDATE purchases ... WHERE status = 'VALIDATED'` lets only one request claim a purchase.
2. `point_awards.purchase_id` is UNIQUE, so the database refuses a second award.
3. The stored transaction hash is checked before any retry.

## Blockchain integration workflow

### Mock mode (`BLOCKCHAIN_MODE=mock`)

Everything runs in MySQL. Every record has `mode = 'mock'` and `status = 'SIMULATED'`. Responses say `authoritative: false` and `"No blockchain transaction was made"`. Nothing claims to be mined.

### Sepolia mode (`BLOCKCHAIN_MODE=sepolia`)

**Earning (shop, then admin, then backend signs):**

```mermaid
sequenceDiagram
    participant Shop
    participant BE as Backend
    participant DB as MySQL
    participant SC as Contract (Sepolia)
    Shop->>BE: POST /purchases (bill)
    BE->>DB: insert PENDING_VALIDATION
    Shop->>BE: POST /purchases/:id/validate
    BE->>DB: VALIDATED
    Note over BE: Admin
    BE->>DB: claim: VALIDATED to AWARDING, insert PENDING records
    BE->>SC: issuePoints(customer, points, purchaseRef) [issuer key]
    BE->>DB: save txHash
    BE->>SC: wait for receipt
    alt confirmed
        BE->>DB: CONFIRMED, POINTS_ISSUED
    else reverted
        BE->>DB: FAILED
    else not mined yet
        BE-->>Admin: 202, call again later
    end
```

**Redeeming (customer signs, backend verifies):**

```mermaid
sequenceDiagram
    participant C as Customer (MetaMask)
    participant FE as Frontend
    participant BE as Backend
    participant SC as Contract
    C->>SC: redeemPoints(points, rewardRef)
    FE->>BE: POST /rewards/:id/redeem {wallet, txHash}
    BE->>SC: receipt: success? sent from wallet? to contract? PointsRedeemed matches?
    BE-->>FE: 201 confirmed (or 202 pending, or 400 rejected)
```

The **customer's own transaction** is signed by MetaMask, so the backend does not need the customer's key. The **issuance** is signed by the backend's issuer key, which is the risky part (see Security).

### Adapting to the real contract

1. Paste the ABI array into `contracts/PointBridge.abi.json`.
2. Set `POINT_BRIDGE_CONTRACT_ADDRESS`, `SEPOLIA_RPC_URL`, and `BLOCKCHAIN_MODE=sepolia`.
3. Start the server. If something is missing, it names it:
   - `Contract ABI is missing: function issuePoints...`: the ABI does not match the assumptions.
4. Change names only in `src/config/contractAdapter.js`. If argument order differs, edit the calls in `src/services/blockchainService.js`.

**Assumed contract surface** (confirm with your teammate):

| Item | Assumed signature | Used for |
|---|---|---|
| `balanceOf` | `(address) view returns (uint256)` | Balance |
| `issuePoints` | `(address customer, uint256 points, bytes32 purchaseRef)`, restricted to the issuer | Awarding |
| `redeemPoints` | `(uint256 points, bytes32 rewardRef)`, called by the customer | Redemption |
| `PointsIssued` | `(address indexed customer, uint256 points, bytes32 indexed purchaseRef)` | History |
| `PointsRedeemed` | `(address indexed customer, uint256 points, bytes32 indexed rewardRef)` | History and redemption check |

`purchaseRef` and `rewardRef` are `keccak256` hashes of `purchase:<uuid>` and `reward:<id>`.

**Ask the contract teammate for:**
- The ABI, the deployed address, and the deployment block.
- That `issuePoints` should reject a `purchaseRef` it has already seen. The backend prevents duplicates too, but the chain should also enforce this.
- That the issuer role is restricted, for example with `onlyOwner` or a role check.
- Whether `redeemPoints` should check the balance and revert when it is too low.

## Testing

Three levels:

| Level | Command | Needs | Covers |
|---|---|---|---|
| Unit | `npm run test:unit` | Nothing | INR parsing, points rounding, config checks, ABI checks |
| API | `npm run test:api` | Nothing (database faked) | Routes, auth, validation, duplicates, award flow, redemption checks |
| Chain | `npm run test:chain` | Deployed contract, RPC, test ETH | Real balance read, receipt handling |

The API tests use `tests/helpers/fakeDb.js`. They never connect to your real database. Tests also set `NODE_ENV=test`, so your `.env` is not loaded.

To test against a real MySQL (optional), create a separate database such as `point_bridge_test` and run the schema against it. Do not run destructive tests against your normal database.

Covered by tests:
- health endpoint, shop listing, and shop validation
- invalid amounts (`0`, `-5`, `12.345`, `1e3`, `abc`) and invalid addresses
- points calculation and rounding
- duplicate purchases (same reference, same and different details) and double awards
- unauthorized admin and shop access (401 and 403), and other shops' purchases (404)
- missing configuration (names listed, no values leaked) and missing ABI functions
- mock-mode behaviour (SIMULATED labels, no claimed transactions)
- blockchain failure during issuance (claim released, retry possible)
- redemption with insufficient points, forged signatures, and replayed requests

**Not covered automatically:** the real contract interaction. Run `npm run test:chain` after deployment. Also check redemption by sending a real MetaMask transaction and posting its hash.

## Security considerations

- **Secrets:** `.env` is git-ignored. `.env.example` contains placeholders only. Private keys never reach the frontend.
- **Shop keys:** random 256-bit values. Only their SHA-256 hash is stored. A shop can see only its own purchases.
- **Admin key:** compared in constant time. It is the only key that can award points or approve shops. Anyone who has it can do both, so store it privately.
- **Customers are not logged in.** Balances and history are public reads. Redemption is proven by MetaMask (sepolia) or a signature (mock). Requests never trust a wallet address alone.
- **Input:** validated with `express-validator`. Amounts are parsed as strings, so no float rounding. All SQL is parameterized. Request bodies are limited to 10 KB.
- **Headers and CORS:** `helmet` sets security headers. CORS allows only `FRONTEND_URL`.
- **Errors:** responses never include stack traces, SQL, RPC URLs, or key values.
- **Rate limiting:** 300 requests per 15 minutes per IP by default.

### The issuer key (risky, testnet only)

Awarding points on Sepolia needs a wallet that is allowed to call `issuePoints`. The backend holds that wallet's key in `ISSUER_PRIVATE_KEY`. Anyone who gets that key can issue points, and that is why:
- use a **dedicated testnet wallet** holding only a little Sepolia ETH;
- never reuse a wallet that has real funds;
- rotate the key after the demo.

Customers do not need this key, because they sign their own redemptions.

### Production would need

- A trusted point-of-sale or payment-provider integration, with signed webhooks, instead of a shop calling the API.
- Real login for shops and staff, with wallet-signature login (sign a server nonce, verify with `ethers.verifyMessage`) or accounts.
- Key rotation, audit logs, and monitoring.
- A hardware-backed or managed signer, not a key in an environment variable.

## Known limitations

- **Shop validation is simulated.** A shop key is enough to mark a bill as validated. Real systems need a trusted POS integration.
- **Shop keys are shown once.** There is no endpoint to rotate a lost key yet. Register a new shop, or change the database row.
- **Awards need manual recovery after a crash.** If the backend crashes after claiming a purchase but before saving a transaction hash, the purchase stays `AWARDING`. The API returns `409` and asks for a manual check. There is no automatic reconciliation.
- **History is limited by the RPC provider.** Event queries span from `CONTRACT_START_BLOCK` to latest, and public providers cap block ranges. Use a paid provider or a narrower start block.
- **Chain history has no shop names.** Shop attribution exists only in MySQL, so confirmed chain events show `shopName: null`.
- **No pagination beyond `limit`.** Shop and reward lists return up to 200 items.
- **Shop and reward fulfilment is manual.** The backend records FULFILLED, but cannot confirm that a customer received the reward.
- **Mock mode is not a blockchain.** It keeps balances in MySQL for demos. Its results mean nothing on-chain.
- **Tests do not cover the real contract** unless you run `npm run test:chain`.
- **Shared-secret authentication only.** Admin and shop keys are not user accounts.
- **Points rule change does not rewrite old purchases.** Each purchase stores `points_calculated` when it is created. Purchases created under the old INR 10 rule keep their old values. If any exist in a development database, delete and re-record them, or recalculate them before awarding.

## Team integration checklist

**For the contract teammate**
- [ ] Share the ABI (JSON array), the deployed Sepolia address, and the deployment block number.
- [ ] Confirm the function and event names in `src/config/contractAdapter.js`, or send your versions.
- [ ] Confirm the argument order of `issuePoints` and `redeemPoints`.
- [ ] Confirm `issuePoints` rejects duplicate `purchaseRef` values.
- [ ] Confirm `issuePoints` is restricted to the issuer address, and that the issuer address is set at deployment.
- [ ] Confirm `redeemPoints` reverts when the balance is insufficient.
- [ ] Confirm `balanceOf` returns the total in whole points, not wei or a scaled value.

**For the frontend teammate**
- [ ] Use `docs/frontend-api-example.js` as a starting point.
- [ ] Set `VITE_API_URL` (or your framework's equivalent) to the backend URL.
- [ ] Customer pages call only public endpoints.
- [ ] For redemption in sepolia mode: call `redeemPoints` through ethers with the MetaMask signer, wait for the receipt, then post `txHash`.
- [ ] For redemption in mock mode: sign the exact message format with `signer.signMessage(...)`, then post `signedMessage` and `signature`.
- [ ] Never place `ADMIN_API_KEY` or a shop key in a public page.
- [ ] Points rule is `floor(rupees / 20)`. Confirm your display rounds the same way (for example, INR 30 shows 1 point, not 2). The backend's value is authoritative, so show the value returned by the API.

**For the backend developer (you)**
- [ ] Paste the real ABI, set the address and RPC URL, then set `BLOCKCHAIN_MODE=sepolia`.
- [ ] Run `npm run test:chain` with `CHAIN_TEST_WALLET` set.
- [ ] Set `ISSUER_PRIVATE_KEY` to a dedicated testnet key.
- [ ] Run the full demo: register a shop, approve it, record a bill, validate, award, check balance, redeem.

## Troubleshooting

| Problem | Likely cause and fix |
|---|---|
| `command not found: node` | Node is not installed. Run `brew install node`, then open a new terminal. |
| `command not found: mysql` | Run `brew install mysql` and `brew services start mysql`. |
| `Startup failed: Invalid configuration... DB_USER` | `.env` is missing or empty. Run `cp .env.example .env` and edit it. |
| `ER_ACCESS_DENIED_ERROR` | Wrong `DB_USER` or `DB_PASSWORD`. Test with `mysql -u <user> -p`. |
| `ECONNREFUSED 127.0.0.1:3306` | MySQL is not running. Run `brew services start mysql`. |
| `ER_NO_SUCH_TABLE` | The schema was not loaded. Run `mysql -u root -p < database/schema.sql`. |
| `Unknown database 'point_bridge'` | Same as above, or `DB_NAME` does not match. |
| `401 Administrator API key is required` | Send the header `X-Admin-Api-Key`. Header names are case-insensitive. |
| CORS error in the browser | The frontend's origin is not in `FRONTEND_URL`. Add it, separated by commas, then restart. |
| `Blockchain integration is not configured correctly` | Sepolia mode but the ABI is `[]` or missing functions. Check the server log for the exact reason. |
| `Contract ABI is missing: function ...` | The ABI does not match the assumed names. Update `src/config/contractAdapter.js`. |
| `invalid address` / `POINT_BRIDGE_CONTRACT_ADDRESS (not a valid Ethereum address)` | Copy the address exactly, starting with `0x`, 40 hex characters. |
| `Blockchain balance read failed` / RPC errors | Check `SEPOLIA_RPC_URL`, your provider's quota, and that the URL is for Sepolia (chain ID 11155111). |
| `Port 5000 is already in use` | Another app uses it. Set `PORT=5001` in `.env`, or stop the other app. |
| Redemption returns 400 "Insufficient points" | Mock mode: award points first. Sepolia mode: the contract balance is too low. |
| Redemption returns 401 "Signature does not belong" | The message was signed with a different wallet than `customerWalletAddress`. |
| Redemption returns 400 "Signed message has expired" | Sign again. Signatures are valid for 10 minutes. |
