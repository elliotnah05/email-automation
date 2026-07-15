/**
 * Telegram delivery. One-time setup:
 *   1. Message @BotFather on Telegram -> /newbot -> copy the token
 *      into Script Property TELEGRAM_BOT_TOKEN.
 *   2. Send any message to the new bot from her account.
 *   3. Run getTelegramChatId() below and put the printed id into
 *      Script Property TELEGRAM_CHAT_ID.
 */

function sendTelegram_(cfg, text) {
  if (!cfg.telegramToken || !cfg.telegramChatId) {
    console.error('Telegram not configured (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID missing).');
    return;
  }

  // Telegram caps messages at 4096 chars; split long digests.
  var chunks = [];
  for (var i = 0; i < text.length; i += 4000) chunks.push(text.slice(i, i + 4000));

  chunks.forEach(function (chunk) {
    var response = UrlFetchApp.fetch(
      'https://api.telegram.org/bot' + cfg.telegramToken + '/sendMessage',
      {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({ chat_id: cfg.telegramChatId, text: chunk }),
        muteHttpExceptions: true
      }
    );
    if (response.getResponseCode() !== 200) {
      console.error('Telegram send failed: ' + response.getContentText());
    }
  });
}

/** Helper: run once after messaging the bot, then check the execution log. */
function getTelegramChatId() {
  var token = getProp_('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('Set TELEGRAM_BOT_TOKEN first.');
  var response = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/getUpdates');
  var updates = JSON.parse(response.getContentText());
  updates.result.forEach(function (u) {
    if (u.message) {
      console.log('Chat id: ' + u.message.chat.id + ' (from ' + u.message.chat.first_name + ')');
    }
  });
  if (!updates.result.length) {
    console.log('No messages yet - send the bot a message on Telegram first, then rerun.');
  }
}
