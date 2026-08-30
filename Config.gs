/**
 * Central configuration. Secrets and switches live in Script Properties
 * (Project Settings > Script Properties) so nothing sensitive sits in code.
 *
 * Required properties:
 *   ANTHROPIC_API_KEY    - API key from console.anthropic.com
 *   TELEGRAM_BOT_TOKEN   - from @BotFather
 *   TELEGRAM_CHAT_ID     - her personal chat id with the bot
 *
 * Optional properties:
 *   OWNER_EMAIL          - her Gmail address (e.g. you@gmail.com). Used to skip
 *                          threads where she sent the last message, and to tell
 *                          a first contact from a follow-up. Worth setting: with
 *                          it unset, drafts may appear on threads she is already
 *                          handling, and every thread is treated as a first
 *                          contact, so the unpaid-Stories and no-reply shapes
 *                          never fire on follow-ups.
 *   RATE_CARD_FILE_ID    - Google Drive file id of the rate card PDF (attached
 *                          on rate requests when set)
 *   RATE_CARD_TEXT       - her rates as plain text (one deliverable + price per
 *                          line). When set, rate-request replies list these
 *                          verbatim inline; when unset, the reply offers to
 *                          send the rate card instead of inventing prices.
 *   CREATOR_NAME         - name used to sign replies (default: "me"); set to
 *                          the creator's first name
 *   AUTO_SEND            - read into the config but intentionally NOT acted on:
 *                          prepareReply_ only ever creates drafts. Kept so the
 *                          switch exists if auto-send is ever wired up.
 *   CLAUDE_MODEL         - override the model (default: claude-sonnet-5;
 *                          set to claude-haiku-4-5 for the cheapest option)
 *
 * Written by the script itself, not by hand:
 *   LOG_SPREADSHEET_ID   - the log sheet, created on first run
 *   THREAD_STATE         - JSON record of how many messages deep each brand
 *                          thread was drafted for, so follow-ups get exactly
 *                          one draft each. Safe to delete; deleting it just
 *                          lets recent threads be drafted again.
 */

var LABELS = {
  PROCESSED: 'AI/Processed',
  BRAND_INQUIRY: 'AI/Brand-Inquiry',
  RATE_CARD: 'AI/Rate-Card-Requested',
  NEEDS_ATTENTION: 'AI/Needs-Attention'
};

var DIGEST_HOUR = 18;          // daily digest at ~6pm (script timezone)
var POLL_MINUTES = 10;         // inbox scan frequency
var MAX_THREADS_PER_RUN = 20;  // safety cap per scan
var LOG_SHEET_NAME = 'Brand Inquiry Log';

function getProp_(key, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  return (v === null || v === '') ? (fallback !== undefined ? fallback : null) : v;
}

function getConfig_() {
  var apiKey = getProp_('ANTHROPIC_API_KEY');
  if (!apiKey) throw new Error('Missing Script Property: ANTHROPIC_API_KEY');
  return {
    apiKey: apiKey,
    model: getProp_('CLAUDE_MODEL', 'claude-sonnet-5'),
    telegramToken: getProp_('TELEGRAM_BOT_TOKEN'),
    telegramChatId: getProp_('TELEGRAM_CHAT_ID'),
    rateCardFileId: getProp_('RATE_CARD_FILE_ID'),
    rateCardText: getProp_('RATE_CARD_TEXT'),
    ownerEmail: getProp_('OWNER_EMAIL'),
    creatorName: getProp_('CREATOR_NAME', 'me'),
    autoSend: getProp_('AUTO_SEND', 'false') === 'true'
  };
}
