# SRPNT Wallet Architecture Research

## Executive Summary

**Recommended Architecture: Privy for user auth + Privy server-side wallets for agent execution.**

Turnkey is a strong alternative with superior policy granularity and TEE security, but Privy's newer "authorization keys + signers" model specifically targets the agentic use case SRPNT needs, with first-class Solana support, server-side signing, and a simpler integration path.

---

## 1. Critical Question: Can Privy Embedded Wallets Sign Server-Side WITHOUT User Popups?

### Answer: YES — via two mechanisms

#### Mechanism A: Application-Owned Wallets (Best for agent wallets)

Privy supports **"Agent-controlled, developer-owned wallets"** where:
- Your backend controls the wallet via **authorization keys** (EC P-256 keypairs)
- No user approval needed — the authorization key IS the owner
- Transactions execute within **policy constraints** only
- Created via `@privy-io/node` SDK or REST API, entirely server-side

```js
// Server-side — NO user interaction required
const {hash} = await privy.wallets().solana().signAndSendTransaction(walletId, {
  caip2: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  transaction: Buffer.from(tx.serialize()).toString('base64'),
  sponsor: true,  // Privy can sponsor gas fees
});
```

#### Mechanism B: User-Owned Wallets + Signers (Best for user→agent delegation)

Privy's **Signers** feature lets users grant scoped permissions to your app:
1. Create an **app authorization key** (P-256 keypair)
2. Register it as a **key quorum** in Privy Dashboard
3. Add the key quorum as a **signer** on the user's wallet with policy constraints
4. Your backend can now sign transactions from user wallets server-side, even when the user is offline

```tsx
// Client-side: Add signer to user's wallet after login
await addSigners({
  address: user.wallet.address,
  signers: [{
    signerId: 'your-key-quorum-id',
    policyIds: ['policy-restricting-what-agent-can-do']
  }]
});
```

```bash
# Server-side: Sign via REST API with authorization signature
curl -X POST https://api.privy.io/v1/wallets/<wallet_id>/rpc \
  -u "<app-id>:<app-secret>" \
  -H "privy-authorization-signature: <signed-with-auth-key>" \
  -d '{"method": "signAndSendTransaction", "caip2": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", ...}'
```

**This is the key insight for SRPNT**: Privy's signers model = user wallets that agents can operate autonomously, with policy guardrails.

---

## 2. Provider Comparison Matrix

| Feature | **Privy** | **Turnkey** | **Dynamic** | **Capsule/Para** |
|---|---|---|---|---|
| **Embedded Solana Wallets** | ✅ Full support | ✅ Full support | ✅ Full support | ✅ Full support |
| **Social Login (email/Google)** | ✅ Email, Google, Apple, Discord, X, SMS | ✅ Email, Google, Apple, Discord, X, SMS, passkeys | ✅ Email, social | ✅ Email, phone, social |
| **BYOW (Phantom etc.)** | ✅ External wallet connectors | ✅ Wallet auth | ✅ Connectors | ✅ Connectors |
| **Server-Side Signing (no user popup)** | ✅ **Via authorization keys + signers** | ✅ **Via API keys + delegated users** | ⚠️ Limited docs | ⚠️ Server SDK exists but unclear Solana support |
| **Solana Policy Engine** | ✅ Program-level, instruction-level, SPL transfers | ✅ **Most granular** — `solana.tx.*` conditions, IDL parsing | ❌ Basic | ❌ Basic |
| **Gas Sponsorship** | ✅ Built-in `sponsor: true` | ✅ Built-in `solSendTransaction` with sponsor | ⚠️ Unclear | ❌ |
| **TEE/Enclave Security** | ✅ Secure enclaves (AWS Nitro) | ✅ **Verifiable enclaves** (attestation proofs) | ❓ | ✅ MPC-based (no TEE) |
| **NodeJS Server SDK** | ✅ `@privy-io/node` | ✅ `@turnkey/sdk-server` | ✅ `@dynamic-sdk/node` | ✅ Server SDK |
| **REST API** | ✅ Full REST API | ✅ Full REST API | ✅ API available | ❓ |
| **Jupiter Integration** | ✅ Community examples | ✅ **Official cookbook** + Jupiter example | ❓ | ❓ |
| **Pricing Model** | Free tier, then usage-based | Usage-based | Free tier, then usage-based | Usage-based |
| **MCP/AI Agent Support** | ✅ MCP, llms.txt, agent skills | ✅ llms.txt, AI-ready docs | ✅ MCP | ✅ Agent skill |
| **SDK Languages** | TS/JS, Rust, Go, Java, Swift, Kotlin, Dart | TS/JS, Go, Ruby, Rust, Python, Swift, Kotlin, Dart | TS/JS, Swift, Kotlin, Flutter | TS/JS, Swift, Kotlin, Flutter |

---

## 3. Deep Dive: Turnkey's Programmatic Signing

Turnkey takes a fundamentally different architectural approach:

### Architecture
- **Parent Organization** → your app
- **Sub-Organization** per user → isolated wallet + user + policies
- **Delegated User** → API-key-only user within each sub-org, controlled by your backend

### Server-Side Signing Flow
1. Create a sub-org for the user (with their passkey/email as authenticator)
2. Add a **Delegated User** with a P-256 API key that YOUR backend holds
3. Define **policies** restricting what the Delegated User can sign
4. Your backend signs transactions using the API key — no user interaction needed

### Policy Engine (Best-in-Class for Solana)

Turnkey's policy language is the most powerful for Solana:

```json
// Allow only Jupiter swap instructions
{
  "policyName": "Allow Jupiter swaps only",
  "effect": "EFFECT_ALLOW",
  "condition": "solana.tx.instructions.count() == 1 && solana.tx.instructions[0].programId == 'JUP4Fb2cqiRUrQjWqiJqoUVNB7VFSSAaGZ4dKgXVRbR'"
}

// Allow transfers only to specific recipient
{
  "policyName": "Allow transfer to specific address",
  "effect": "EFFECT_ALLOW",
  "condition": "solana.tx.transfers.count() == 1 && solana.tx.transfers[0].to == '<RECIPIENT>'"
}

// Restrict SPL token transfer amounts
{
  "effect": "EFFECT_ALLOW",
  "condition": "solana.tx.spl_transfers.all(transfer, transfer.amount < 1000000) && solana.tx.spl_transfers.all(transfer, transfer.token_mint == 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')"
}
```

Turnkey also supports **Smart Contract Interfaces** — upload a Solana program IDL and create policies based on decoded instruction names and parameters. This is extremely powerful for constraining agent behavior to specific perps operations.

### Sessions
Turnkey supports **read-write sessions** that allow touch-free signing after initial authentication — critical for 24/7 agent operation.

### Trade-off vs Privy
- **Pro**: Most granular policy engine, verifiable TEE attestation, official Jupiter cookbook
- **Con**: More complex setup (sub-orgs, delegated users), slightly steeper learning curve, no native "signers" abstraction for user wallets

---

## 4. Jupiter Perps V2 — Custodian Account Model

### How Jupiter Perps Actually Works

Jupiter Perpetuals V2 uses an **on-chain custodian account model**:

1. **Custody Account**: Each user has a PDA-based custody account that holds their deposited collateral (USDC). This is an on-chain account owned by the Perps program.

2. **Deposit Flow**: User signs a transaction to deposit USDC into their custody account. Once deposited, the funds are managed by the Perps program.

3. **Trading**: Opening/closing positions and adjusting margin are done via instructions signed by the custody account owner. The Perps program validates and executes these against the custody account balance.

4. **Withdrawal**: User signs a withdrawal instruction to move funds from the custody account back to their wallet.

### Implications for SRPNT

**This is actually ideal for agent trading** because:
- The agent wallet only needs to interact with the Perps program — it doesn't need to send arbitrary transfers
- You can scope agent permissions narrowly: "only sign transactions that interact with the Jupiter Perps program"
- Funds deposited into the perps custody account are isolated from the agent's general wallet balance
- The agent can't steal user funds because it can only operate within the perps program's constraints

**Architecture pattern**:
```
User Wallet (Privy embedded) 
  → Deposit USDC to perps custody account (one-time, user-approved)
  → Agent signer added to user wallet with perps-only policy
  → Agent opens/closes positions 24/7 (server-side, no user approval)
  → User can withdraw from custody account anytime
```

The Perps API is still officially a work-in-progress, but the Anchor IDL is available at: https://github.com/julianfssen/jupiter-perps-anchor-idl-parsing

---

## 5. Squads Protocol — Multisig for Agent Wallets

Squads Protocol provides on-chain multisig wallets on Solana with:
- Program-derived wallet addresses
- Configurable member thresholds (e.g., 2-of-3 multisig)
- Member-based permission structure
- Can be used to create "controlled wallets" where both the user AND the agent are members

**Relevance to SRPNT**: Squads could serve as an alternative to Privy/Turnkey signers for creating wallets where:
- User is a member (can approve/reject)
- Agent's API key is a member (can propose transactions)
- Threshold set to 1-of-2 for autonomous agent operation
- Or 2-of-2 for high-value operations requiring user + agent co-signing

**Trade-off**: More on-chain governance overhead (each transaction requires a proposal + execution cycle), not ideal for high-frequency trading. Better suited for treasury management than 24/7 automated trading.

---

## 6. Recommended Architecture for SRPNT

### Layer 1: User Authentication + Embedded Wallets

**Use Privy** for user onboarding:
- Social login (email/Google) creates embedded Solana wallets
- BYOW support for Phantom/etc. via external wallet connectors
- Auto-create embedded wallets on login: `createOnLogin: 'all-users'`

### Layer 2: Agent Operational Wallets

**Use Privy application-owned wallets** for each agent:
- Created server-side via `@privy-io/node` or REST API
- Owned by your authorization key — no user approval needed
- Policy-constrained (only interact with Jupiter Perps program, max position sizes, etc.)
- 24/7 autonomous signing

```
User logs in → Gets embedded wallet (Privy)
                   ↓
User deposits USDC to agent wallet (one-time user-approved tx)
                   ↓
Agent wallet trades on Jupiter Perps (server-side, no user popup)
                   ↓
Profits flow back to user wallet (policy-governed)
```

### Layer 3: Delegation Path (User → Agent)

**Two options depending on custody model:**

#### Option A: Separate Agent Wallet (Recommended for V1)
```
User Embedded Wallet ──SOL/USDC transfer──→ Agent Wallet ──deposits to──→ Jupiter Perps Custody
                                           (owned by auth key)
                                           (trades 24/7)
Agent Wallet ←──withdraws from── Jupiter Perps Custody
Agent Wallet ──SOL/USDC transfer──→ User Embedded Wallet (policy: only to user's address)
```
- Simplest implementation
- Agent wallet is application-owned, fully autonomous
- User trusts the platform (like a CEX model but non-custodial at infrastructure level)
- Policies prevent agent from sending funds anywhere except user's address

#### Option B: User Wallet + Agent Signer (More trustless)
```
User Embedded Wallet ←──agent signer added──→ (user approves once)
         ↓
User Wallet deposits USDC to Jupiter Perps Custody
         ↓
Agent signer opens/closes positions on behalf of user wallet
         ↓
User can revoke agent signer anytime
```
- User retains full custody
- Agent is a "signer" with scoped permissions on the user's wallet
- More complex implementation but better trust model
- Privy's signer system + policies make this viable

### Funding Agent Wallets: Simplest Path

**Option A (Separate wallets)**: User signs one `SystemProgram.transfer` or SPL token transfer from their embedded wallet to the agent wallet address. This is a single, standard Solana transaction.

**Option B (Signers model)**: No separate funding needed — the agent operates directly from the user's wallet balance via the signer permission.

---

## 7. Policy Examples for SRPNT Agent Wallets

### Privy Policies

```json
// Allow agent to only interact with Jupiter Perps program
{
  "name": "Allow Jupiter Perps only",
  "method": "signAndSendTransaction",
  "conditions": [{
    "field_source": "solana_program_instruction",
    "field": "programId",
    "operator": "eq",
    "value": "PERPHjPqL6bV8Z3f5kPSJZZvq6o5KyJpSaKmHqg6rJN"
  }],
  "action": "ALLOW"
}

// Allow transfers only back to user's wallet
{
  "name": "Allow transfer to user only",
  "method": "signAndSendTransaction",
  "conditions": [{
    "field_source": "solana_system_program_instruction",
    "field": "Transfer.to",
    "operator": "eq",
    "value": "<USER_WALLET_ADDRESS>"
  }],
  "action": "ALLOW"
}

// Deny all other transactions
{
  "name": "Deny everything else",
  "method": "signAndSendTransaction",
  "conditions": [],
  "action": "DENY"
}
```

### Turnkey Policies (if you choose Turnkey)

```json
// Allow only Jupiter Perps instructions
{
  "policyName": "Allow Jupiter Perps only",
  "effect": "EFFECT_ALLOW",
  "condition": "solana.tx.instructions.all(ix, ix.program_id == 'PERPHjPqL6bV8Z3f5kPSJZZvq6o5KyJpSaKmHqg6rJN')"
}

// Allow transfers only to user address
{
  "policyName": "Allow transfer to user only",
  "effect": "EFFECT_ALLOW",
  "condition": "solana.tx.transfers.all(transfer, transfer.to == '<USER_ADDRESS>')"
}
```

---

## 8. Final Recommendation

### For SRPNT V1: **Privy** is the right choice

**Why:**
1. **Server-side signing without user popups** — confirmed working via authorization keys
2. **Signers model** — elegant delegation from user wallets to agents with policy guardrails
3. **First-class Solana support** — `@solana/kit` integration, SPL token policies, gas sponsorship
4. **Simplest path** — single provider for both user auth AND agent wallets
5. **Policy engine** — supports Solana program-level and instruction-level constraints
6. **Mature REST API** — works from any backend language

**When to consider Turnkey instead:**
- If you need the **most granular policy engine** (IDL-level Solana program instruction decoding)
- If you require **verifiable TEE attestation** (important for institutional/regulatory trust)
- If you want the **official Jupiter cookbook integration**
- If you're building for enterprise/custodial use cases

**When to consider Dynamic:**
- If you need multi-chain focus beyond Solana
- If you prefer their UI/UX components

**When to consider Para (Capsule):**
- If you specifically want MPC-based key splitting (no TEE dependency)
- If you're already in their ecosystem

### Implementation Priority

1. **Week 1**: Set up Privy React SDK with social login + embedded Solana wallets
2. **Week 2**: Implement agent wallet creation via `@privy-io/node` with authorization keys
3. **Week 3**: Add signer-based delegation (user→agent) with perps-only policies
4. **Week 4**: Integrate Jupiter Perps V2 IDL for position management
5. **Week 5**: Add monitoring via Privy webhooks (transaction + balance events)
