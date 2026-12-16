# `/remind` Command Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add `/remind` command (Params mode first, LLM mode second with rich failure fallback + params guide) to `tele-bot-handling` writing validated events into `nhac-lich`'s `EVENTS` sheet.

**Architecture:** `tele-bot-handling/my_fx_remind.js` handles `/remind` command and `rm:*` callbacks using `REMIND_SS_ID`, `REMIND_CHAT_ID`, `REMIND_THREAD_ID`, and `REMIND_ALLOWED_USERS` from `config.js`/`secrets.js`. Shared validation mirrors `nhac-lich/Schedule.js` (`validateEvent_`, `parseOffsets_`).

**Tech Stack:** Google Apps Script V8, Groq LLM (`callAIWithFallback`), Telegram Bot API, Node.js test runner (`node --test`).

---

### Task 1: Config, Secrets & Routing
- Update `tele-bot-handling/secrets.example.js`, `tele-bot-handling/secrets.js`, `tele-bot-handling/config.js`, and `tele-bot-handling/routing.js` for `REMIND_SS_ID`, `REMIND_CHAT_ID`, `REMIND_THREAD_ID`, `REMIND_ALLOWED_USERS`, `/remind`, and `rm:`.

### Task 2: `my_fx_remind.js` — Phase 1 (Params Parser, Validator, Sheet Writer) + Phase 2 (LLM Mode, Preview Callbacks, Failure Fallback)
- Implement `parseRemindParams`, `validateRemindFields`, `buildParamsHelpHtml`, `buildPrefilledParamsCmd`, `saveRemindToSheet`, `parseRemindWithLLM`, `buildLlmFailureHtml`, `cmd_remind`, `cmd_cb_remind`, and `test_remind_params`.

### Task 3: Regression Tests & Push to GAS
- Add `/home/ubuntu/GAS/tests/tele-bot-remind.test.js` covering params parsing, all 5 recurrence validation rules, Sheet header mapping & `evt_XXX` ID generation, LLM success preview + `rm:ok` / `rm:no` callbacks, LLM failure fallback message with pre-filled params + guide, and `REMIND_CHAT_ID` / `REMIND_THREAD_ID` / `REMIND_ALLOWED_USERS` enforcement.
- Run `node --test /home/ubuntu/GAS/tests/*.test.js` and push `tele-bot-handling` via `clasp push -f`.
