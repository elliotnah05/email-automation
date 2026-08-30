# Brand Inquiry Autopilot

Gmail automation for a content creator, built on Google Apps Script + the Claude API.

**What it does**

1. **Every 10 minutes** it scans her inbox for new emails, uses Claude to spot genuine
   brand / PR / marketing inquiries, and drafts a reply in her voice. First contact and
   follow-ups run under different rules:
   - **First contact** always gets the same shape — her **rates** inline (with the rate
     card PDF attached) *and* the **gifted-for-Stories** alternative, then a line asking
     which they prefer. It never turns an opening email down, not even one that says up
     front that the collab is unpaid. Whether the work is worth taking is her call, made
     when she reads the draft.
   - **Follow-ups** are read for whether the brand is still in the conversation. A live
     reply gets its own draft: her **rates** if they asked about pricing; a
     **Stories-only counter-offer** if they came back wanting unpaid TikToks or reels —
     it says she cannot do those unpaid and offers an Instagram Story instead, never a
     decline; or a short **acknowledgement** otherwise. A brand that passes, withdraws,
     or says the budget does not work **ends the thread with no draft at all** — still
     labelled, still logged, and called out in the evening Telegram digest so the stopped
     thread stays visible.
2. **Drafts only** — every reply lands as a ready-to-send draft in the thread; she opens it
   and hits send. Nothing is ever sent automatically: auto-send is disabled in code
   regardless of the `AUTO_SEND` property, so flipping that property cannot put mail on
   the wire on its own.
3. **Every day at ~6pm** it sends her a Telegram digest: who reached out, what they
   want, budgets, deadlines, and how many drafts are waiting for her approval.
4. Every inquiry is also logged to a Google Sheet — a free running CRM of brand
   contacts and budgets.

Gmail labels show exactly what the bot did: `AI/Brand-Inquiry`, `AI/Rate-Card-Requested`,
`AI/Needs-Attention` (high-priority or errored), `AI/Processed` (internal bookkeeping —
prevents double replies).

**Safety rails built in:** it never drafts twice for the same message, never drafts when
she sent the last message on a thread, and only looks at mail from the last 2 days.

Brand threads stay watched after the first draft: when a brand writes back on a thread she
has already answered, that reply is read with the earlier messages as context and gets its
own draft — unless the brand has closed the conversation, in which case the thread simply
stops there. At most one draft per inbound message — if she edits or deletes a draft, the
next poll leaves it alone.

---

## Setup (~15 minutes, done in HER Google account)

### 1. Create the Apps Script project

1. While signed in as her, go to [script.google.com](https://script.google.com) → **New project**.
2. Name it (e.g. "Brand Inquiry Autopilot").
3. Copy each `.gs` file from this folder into the editor (File → add script file, match the names).
4. Click the gear (Project Settings) → check **"Show appsscript.json manifest file"**,
   then replace its contents with the `appsscript.json` from this folder.
   Set `timeZone` to her actual timezone if it isn't `Asia/Singapore`.

### 2. Script Properties (Project Settings → Script Properties)

| Property | Required | Value |
|---|---|---|
| `ANTHROPIC_API_KEY` | ✅ | API key from [console.anthropic.com](https://console.anthropic.com) |
| `TELEGRAM_BOT_TOKEN` | ✅ | See Telegram steps below |
| `TELEGRAM_CHAT_ID` | ✅ | See Telegram steps below |
| `RATE_CARD_FILE_ID` | recommended | Drive file id of her rate card PDF — the long id in the file's share URL |
| `CREATOR_NAME` | recommended | Name to sign replies with, e.g. `Aisha` |
| `AUTO_SEND` | optional | Leave unset (draft mode). Set `true` later to auto-send acknowledgments |
| `CLAUDE_MODEL` | optional | Defaults to `claude-sonnet-5`. Set `claude-haiku-4-5` for the cheapest option |

### 3. Telegram bot (5 minutes)

1. In Telegram, message **@BotFather** → `/newbot` → follow prompts → copy the token
   into `TELEGRAM_BOT_TOKEN`.
2. From her Telegram account, send the new bot any message (e.g. "hi").
3. In the Apps Script editor, run the function `getTelegramChatId` and open the
   execution log — copy the printed chat id into `TELEGRAM_CHAT_ID`.

### 4. Install and test

1. Run `setup()` once. Google will ask her to authorize Gmail/Drive/Sheets access —
   accept. This creates the labels, the log sheet, and both timers.
2. Run `testClaude()` — the log should show a parsed JSON analysis of a fake brand email.
3. Send a test "brand inquiry" email to her inbox from another account, wait ~10 minutes
   (or run `testProcessInbox()`), and check: labels applied, draft created, row in the sheet.
4. Run `testDigest()` — the digest should arrive on Telegram.

That's it. It runs by itself from here.

---

## Day-2 operations

- **Auto-send is off, and the property does not turn it on:** `prepareReply_` in `Main.gs`
  creates drafts and nothing else, deliberately ignoring `AUTO_SEND`. Setting that property
  has no effect today — making it live means editing that function.
- **Costs:** Claude API usage is a few cents per day at typical inquiry volume on the
  default model; near-zero on Haiku. Apps Script, Gmail, Sheets, Telegram are free.
- **If something misfires:** threads that error get `AI/Needs-Attention` and are retried
  on the next run. Execution logs are under "Executions" in the Apps Script editor.
- **Tuning the classifier:** the behavior lives in the prompts in `Claude.gs`
  (`analyzeEmail_` for classification/replies, `composeDigest_` for the digest tone).

---

## Source control & updating the bot

There are **two separate places** this code lives, and they don't update each other:

| Where | What it is | How to update it | Tool |
|---|---|---|---|
| **Google Apps Script** | The **live bot** running on Google's servers | `clasp push` | [clasp](https://github.com/google/clasp) |
| **This GitHub repo** | A source-code **snapshot / backup** | `git push` | git |

Pushing to GitHub does **not** touch the running bot, and running `clasp push` does **not**
update GitHub. To change behavior for real, edit the `.gs` files, then run **both**:

```bash
clasp push          # deploy the change to the live bot
git commit -am "..." && git push   # save the change to GitHub
```

**Secrets are never in this repo.** They live in Apps Script **Script Properties**
(`ANTHROPIC_API_KEY`, Telegram token/chat id), and `.gitignore` keeps the key file and
`.clasp.json` out of git. If you clone this repo onto a new machine, copy
`.clasp.json.example` to `.clasp.json` and fill in your Apps Script project's script id
(Project Settings → IDs) before running clasp.
