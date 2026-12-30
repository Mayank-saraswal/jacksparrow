# Local review checklist • 0713341
- [x] Chat consent and receipt path
- [ ] Durable report workers
- Deferred by request — Memory sessions
- [ ] Event inbox and delivery
- [ ] Disposable browser
- [ ] Evaluation and traces
- [ ] Chat-first navigation and UI

No release, production migration or external delivery. Use synthetic loopback tests.

## 1 • Consent
The previous UI used decision mutations and linked callbacks. Now /api/chat persists a one-use server cursor over the displayed revision. Web and Expo echo the latest question reference. “review draft” refreshes a single pending web preview. Discard additional drafts first. Existing protected ID mutations remain for API compatibility. Typed linked replies and old callbacks cannot prove the originating link and preview, so request a new private web draft. Provider writes still use runApproved, never a model result. Review patterns from [Microsoft](https://learn.microsoft.com/en-us/azure/bot-service/bot-builder-primitive-prompts?view=azure-bot-service-4.0) and [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html).
