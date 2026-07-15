/**
 * One-time setup and test helpers.
 */

/**
 * Run this ONCE after filling in Script Properties.
 * Creates the Gmail labels and installs both time triggers.
 * Safe to rerun - it replaces existing triggers instead of duplicating them.
 */
function setup() {
  getConfig_(); // fails fast if ANTHROPIC_API_KEY is missing

  Object.keys(LABELS).forEach(function (k) { getOrCreateLabel_(LABELS[k]); });
  getLogSheet_(); // creates the log spreadsheet on first run

  // Remove any triggers previously installed by this script.
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'processInbox' || t.getHandlerFunction() === 'sendDailyDigest') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('processInbox')
    .timeBased()
    .everyMinutes(POLL_MINUTES)
    .create();

  ScriptApp.newTrigger('sendDailyDigest')
    .timeBased()
    .everyDays(1)
    .atHour(DIGEST_HOUR)
    .create();

  console.log('Setup complete. Labels created, log sheet ready, triggers installed:');
  console.log('- processInbox every ' + POLL_MINUTES + ' minutes');
  console.log('- sendDailyDigest daily around ' + DIGEST_HOUR + ':00');
}

/** Manually process the inbox once - useful for the first test. */
function testProcessInbox() {
  processInbox();
  console.log('Done. Check Gmail for AI/* labels and drafts, and the log sheet for rows.');
}

/** Manually fire the digest - useful for testing Telegram delivery. */
function testDigest() {
  sendDailyDigest();
  console.log('Digest sent (or attempted - check the log above for errors).');
}

/** Quick connectivity check for the Claude API key and model. */
function testClaude() {
  var cfg = getConfig_();
  var result = analyzeEmail_(
    cfg,
    'sarah@brandagency.com',
    'Collaboration opportunity with GlowSkin',
    'Hi! I\'m Sarah from Brand Agency representing GlowSkin skincare. We love your content ' +
    'and would like to discuss a paid partnership - 1 reel and 2 stories in August. ' +
    'Could you share your rate card? Budget is around $1,500. Best, Sarah'
  );
  console.log(JSON.stringify(result, null, 2));
}
