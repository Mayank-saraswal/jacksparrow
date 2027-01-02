# Grounded readings and specialist evidence

## What a user can ask

- Attach a JSON row or a list of up to 16 rows and ask “Extract status, count and date”. A row may supply a source name, ID, unit, status (pending or complete), integer count, observation date and dueDate. Use ISO dates. Ask for a specific ticket by its full ID. For a filtered count such as “How many pending tickets?”, supply a distinct ID, unit and status per record.
- Provide a short quantified statement in the message or attachment. For example, “Store: six parcels pending. Extract status and count.” Roman Hindi examples include “Ginti aur sthiti batao” with “Desk: saat invoices baaki hain.” The grammar handles a limited set of quantities, units, status words and explicit corrections. A correction must concern the same unit.
- In an authorized room address two members and give two separately labelled notes. Ask for a comparison of status and count, or ask each member to pick a relevant sentence. If a result is missing, the lead qualifies the answer. The lead asks for clarification on detected disagreement.

## Evidence boundary

The submitted rows are evidence of what the user supplied. They cannot establish delivery, payment, account facts or any external change. Nothing in this path issues, approves or retries an action. The existing provider and approval ledgers remain authoritative for external effects.

1. The web and Expo endpoint admits an authenticated immutable turn. For ordinary chat the worker reconstructs the canonical content and checks the original digest before dispatch, including on recovery. Bot turns use their existing versioned membership check.
2. The shared extractor reads a complete bounded source with strict row shapes and source indices. It rejects unknown JSON properties, duplicate keys or IDs, invalid values, incomplete data, changed units and unsupported filters. It never infers temporal priority from row order. If the request is recognized but unsupported, it requests more evidence. General conversation outside this grammar continues to use normal routing.
3. Before publishing an ordinary durable answer, the transaction locks the input, verifies the original actor, scope, conversation, message and digest, recomputes the evidence and checks the turn fence. Transcript metadata stores only the facts/v1 decision, origin, fields, corrected flag and row coordinates. The compiler omits these turns from subsequent model history. Attachments follow the existing intent retention policy. Coordinates cannot reconstruct an expired attachment.
4. For a two-note assignment the existing bounded workers each receive the common question and their own note without private history, credentials, other note or tools. Each gets up to 64 output tokens per attempt. The only new response form is a row-specific line key or NONE. Legacy structured replies must match a full source line and ref. Only normal termination is eligible. The lead checks all lines for supported contradictions before selection and verifies each sealed result under the publication fence. It records source and line coordinates in the lead-v2 receipt. Old note checkpoints cannot satisfy the new scope.
5. The coverage is finite. Source membership proves quotation fidelity. Selection relevance, arbitrary natural-language entailment, source authenticity and unmarked omissions cannot be inferred from it. A quoted statement or partial excerpt conveys no authority. No model is asked to certify its own output.

## Offline verification

Run from the repository with application and mobile dependencies present. Use a disposable PostgreSQL database with pgvector and the repository's test-database setup. The named integration tests enter through the chat route, dispatch the real worker, read the durable reply and check evidence and action state. These tests mock inference, identity and external services.

```sh
npm test -- src/server/agent/grounded.test.ts src/server/agent/routing.test.ts src/server/bots/lead.test.ts
npm run test:integration -- tests/assistant.integration.ts -t 'Grounded|persistent Bots|M8 |M7 chat|proof|receipt'
```

No migration or production setting changes are needed. An older worker does not implement these admission and evidence checks. Drain affected jobs before any coordinated switch and quarantine incompatible note checkpoints. Never substitute an older partial result or replay an external action to resolve a missing quotation.
