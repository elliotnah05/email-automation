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
 *   RATE_CARD_FILE_ID    - Google Drive file id of the rate card PDF
 *   CREATOR_NAME         - name used to sign replies (default: "me")
 *   AUTO_SEND            - "true" to send acknowledgments automatically.
 *                          Anything else = draft mode (she reviews & hits send).
 *   CLAUDE_MODEL         - override the model (default: claude-opus-4-8;
 *                          set to claude-haiku-4-5 for the cheapest option)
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
    model: getProp_('CLAUDE_MODEL', 'claude-opus-4-8'),
    telegramToken: getProp_('TELEGRAM_BOT_TOKEN'),
    telegramChatId: getProp_('TELEGRAM_CHAT_ID'),
    rateCardFileId: getProp_('RATE_CARD_FILE_ID'),
    creatorName: getProp_('CREATOR_NAME', 'me'),
    autoSend: getProp_('AUTO_SEND', 'false') === 'true'
  };
}
