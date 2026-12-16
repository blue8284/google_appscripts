# GAS Mail Triage & Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor `read-mail` and `tele-bot-handling` with unified `secrets.js` / `ScriptProperties` config and implement `/mail` Telegram triage (`Read` Rich HTML / `.md`, `Kill`, `Auto-Kill`, `Mark all as read`) backed by shared Google Sheets.

**Architecture:** Both Apps Script projects share spreadsheet `MAIL_SS_ID` (`AutoKill_Senders` and `Mail_Triage` tabs). `read-mail` runs periodic `AutoKill_Senders` cleanup + existing `ROUTES`; `tele-bot-handling` handles `/mail` scanning, sender grouping, Groq classification/summarization, and `ml:*` button callbacks directly via `GmailApp` / `Gmail.Users.Threads.remove`.

**Tech Stack:** Google Apps Script V8 (`.js`, `.json`), `clasp` 3.3.0, Telegram Bot API (`sendMessage`, `editMessageText`, `sendRichMessage`, `sendDocument`, `answerCallbackQuery`), Groq Chat Completions API, Node.js test runner (`node --test`) for local regression tests.

## Global Constraints

- Preserve all untouched scripts (`Handler.js`, `setup.js`, `telebot_in.js`, `my_fx_call_functions.js`, `my_fx_create_poll.js`, `test_terminal.js`, `read-mail/test.js`); remove only dead commented keys in `my_fx_News.js`.
- `secrets.js` must be gitignored in `/home/ubuntu/GAS/.gitignore` and NOT listed in `.claspignore`.
- `MAIL_OUTPUT_CHAT_ID` and `MAIL_OUTPUT_THREAD_ID` control where `/mail` output goes (fallback to triggering chat/thread if empty).
- Escape HTML (`&`, `<`, `>`, `"`) on all email fields before sending HTML / Rich HTML to Telegram.
- Do not push to GitHub until after GAS testing succeeds.

---

### Task 1: Unified Secrets & `read-mail` Modular Refactor

**Files:**
- Modify: `/home/ubuntu/GAS/.gitignore`
- Create: `/home/ubuntu/GAS/read-mail/secrets.example.js`, `/home/ubuntu/GAS/read-mail/secrets.js`, `/home/ubuntu/GAS/read-mail/config.js`, `/home/ubuntu/GAS/read-mail/routes.js`, `/home/ubuntu/GAS/read-mail/telegram.js`, `/home/ubuntu/GAS/read-mail/sheet_mapping.js`, `/home/ubuntu/GAS/read-mail/fx_handlers.js`, `/home/ubuntu/GAS/read-mail/main.js`
- Delete: `/home/ubuntu/GAS/read-mail/Code.js`
- Modify: `/home/ubuntu/GAS/read-mail/appsscript.json`
- Test: `/home/ubuntu/GAS/tests/read-mail.test.js`

- [ ] **Step 1:** Add `secrets.js` and `**/secrets.js` to `/home/ubuntu/GAS/.gitignore`.
- [ ] **Step 2:** Create `secrets.example.js`, `secrets.js` (migrated values from `Code.js`), and `config.js` (`getSecret`, `CHAT`, `SPREADSHEET_ID`, `LABEL_NAME`, `AUTO_KILL_SHEET`).
- [ ] **Step 3:** Split `Code.js` cleanly into `routes.js`, `telegram.js`, `sheet_mapping.js`, `fx_handlers.js`, `main.js` (adding `cleanupAutoKillSenders(ss)` before `ROUTES` in `mainGmailProcessor()`).
- [ ] **Step 4:** Remove `Code.js` and add `oauthScopes` (including `https://mail.google.com/`, `spreadsheets`, `script.external_request`) to `appsscript.json`.
- [ ] **Step 5:** Write & run `/home/ubuntu/GAS/tests/read-mail.test.js` covering `getSecret`, `ROUTES`, `extract`, `render`, `vcbDebit`, `vcbCredit`, `vpbCredit`, `bgaEnd`, `bqlFee`, and `cleanupAutoKillSenders`.

---

### Task 2: Refactor `tele-bot-handling` Secrets, Core Helpers & Bug Fixes

**Files:**
- Create: `/home/ubuntu/GAS/tele-bot-handling/secrets.example.js`, `/home/ubuntu/GAS/tele-bot-handling/secrets.js`
- Modify: `/home/ubuntu/GAS/tele-bot-handling/config.js`, `/home/ubuntu/GAS/tele-bot-handling/main.js`, `/home/ubuntu/GAS/tele-bot-handling/telebot_out.js`, `/home/ubuntu/GAS/tele-bot-handling/my_fx_call_AI_API.js`, `/home/ubuntu/GAS/tele-bot-handling/my_fx_update_cate.js`, `/home/ubuntu/GAS/tele-bot-handling/my_fx_News.js`, `/home/ubuntu/GAS/tele-bot-handling/appsscript.json`

- [ ] **Step 1:** Create `secrets.example.js` and `secrets.js` (including `MAIL_OUTPUT_CHAT_ID` and `MAIL_OUTPUT_THREAD_ID`).
- [ ] **Step 2:** Update `config.js` with `getSecret()`, `MAIL_SS_ID`, `MAIL_OUTPUT_CHAT_ID`, `MAIL_OUTPUT_THREAD_ID`, `TRIAGE_LABEL`, `AUTO_KILL_SHEET`, `MAIL_TRIAGE_SHEET`, and keep `token`, `telegramUrl`, `webAppUrl`, `ssId`.
- [ ] **Step 3:** Update `my_fx_call_AI_API.js` to read `GROQ_API_KEY` and `SKILL_JSON_FILE_ID` via `getSecret()`, removing commented Google API keys. Remove commented API key lines in `my_fx_News.js`.
- [ ] **Step 4:** Fix `main.js` `doPost` `catch (err)` early return; wrap `my_fx_update_cate.js` test data inside `test_fx_update_cate()` and use `MAIL_SS_ID`.
- [ ] **Step 5:** Extend `telebot_out.js` (`sendInlineKeyboard` options for `message_thread_id`/`reply_to_message_id`/`muteHttpExceptions`, and `editMessageText` `muteHttpExceptions`). Add `oauthScopes` to `tele-bot-handling/appsscript.json`.

---

### Task 3: Implement `/mail` Triage & Callbacks (`tele-bot-handling`)

**Files:**
- Create: `/home/ubuntu/GAS/tele-bot-handling/my_fx_mail.js`
- Modify: `/home/ubuntu/GAS/tele-bot-handling/routing.js`
- Test: `/home/ubuntu/GAS/tests/tele-bot-mail.test.js`

- [ ] **Step 1:** Add `/mail` command and `ml:` callback prefix to `routing.js`.
- [ ] **Step 2:** Implement `my_fx_mail.js`:
  - `cmd_mail(data)`: admin whitelist, `LockService` + `CacheService` idempotency, Gmail search `in:inbox is:unread -label:AutoRead -label:TriageSent`, AutoKill pre-filter, sender grouping, Groq batch classification & summary with fallback, Telegram cards with `[📖 Read] [🗑️ Kill] [⛔ Auto-Kill]` routed to `MAIL_OUTPUT_CHAT_ID`/`MAIL_OUTPUT_THREAD_ID` (or caller chat), `TriageSent` labeling, `Mail_Triage` sheet persistence, and summary message with `[✓ Mark all as read]`.
  - `cmd_cb_mail(data)`: instant `answerCallbackQuery`, admin check, dispatch `r` (Rich HTML `<details><summary>` `<= 3500` chars or `.md` Blob via `sendMedia`), `k` (`Gmail.Users.Threads.remove`), `ak` (append `AutoKill_Senders` + permanent remove), and `ma` (mark all `PENDING` threads in batch as read).
- [ ] **Step 3:** Write & run `/home/ubuntu/GAS/tests/tele-bot-mail.test.js` covering `parseSender`, grouping, AI JSON parsing + fallback, `escapeHtml`, Rich HTML vs `.md` threshold, `cmd_mail` deduplication + AutoKill pre-filter, and `cmd_cb_mail` (`r`, `k`, `ak`, `ma`).

---

### Task 4: Verify & Push to Google Apps Script

- [ ] **Step 1:** Run all Node tests (`node --test /home/ubuntu/GAS/tests/*.test.js`).
- [ ] **Step 2:** Verify `clasp show-file-status` and run `clasp push -f` in both `/home/ubuntu/GAS/read-mail` and `/home/ubuntu/GAS/tele-bot-handling`.
- [ ] **Step 3:** Verify `git status` shows no `secrets.js` tracked anywhere, and commit the refactored code locally (without pushing to GitHub yet).
