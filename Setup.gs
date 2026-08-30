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

/**
 * Maintenance: clear AI/Processed from recent inbox threads and re-scan them.
 * Useful after a classifier/prompt change to re-evaluate mail that was already
 * handled. Threads that already carry AI/Brand-Inquiry (and therefore already
 * have a draft) are left untouched, so re-running never creates a duplicate
 * draft. Existing drafts are never deleted.
 */
function reprocessRecent() {
  var processed = GmailApp.getUserLabelByName(LABELS.PROCESSED);
  if (processed) {
    var query = 'in:inbox newer_than:2d label:' +
        LABELS.PROCESSED.replace('/', '-').toLowerCase() +
        ' -label:' + LABELS.BRAND_INQUIRY.replace('/', '-').toLowerCase();
    var threads = GmailApp.search(query, 0, 100);
    threads.forEach(function (t) { t.removeLabel(processed); });
    console.log('Cleared ' + LABELS.PROCESSED + ' from ' + threads.length + ' thread(s).');
  } else {
    console.log('No ' + LABELS.PROCESSED + ' label exists yet.');
  }
  console.log('Re-scanning inbox...');
  processInbox();
  console.log('Done. Check Drafts, the AI/* labels, and the log sheet.');
}

/**
 * Quick connectivity check for the Claude API key and model, on a first contact.
 * Expect reply_shape "first_contact": her rates AND the gifted-Stories option,
 * never a decline.
 */
function testClaude() {
  var cfg = getConfig_();
  var result = analyzeEmail_(
    cfg,
    'sarah@brandagency.com',
    'Collaboration opportunity with GlowSkin',
    'Hi! I\'m Sarah from Brand Agency representing GlowSkin skincare. We love your content ' +
    'and would like to discuss a paid partnership - 1 reel and 2 stories in August. ' +
    'Could you share your rate card? Budget is around $1,500. Best, Sarah',
    '',      // no thread history
    false    // first contact
  );
  console.log(JSON.stringify(result, null, 2));
}

/**
 * The two follow-up outcomes, without waiting for a real brand to write back.
 * Expect, in order: "no_reply" with client_closed_door true and an empty
 * suggested_reply (nothing would be drafted); a normal "rate_request" draft; and
 * "unpaid_stories_only", which must offer an Instagram Story rather than decline.
 */
function testFollowUps() {
  var cfg = getConfig_();
  var history =
    'From: sarah@brandagency.com\nHi! We would love to work with you on GlowSkin.\n\n--\n\n' +
    'From: ' + cfg.creatorName + ' (her own earlier reply)\nAs I do charge for in-feed ' +
    'postings, here are my rates... Alternatively, I am open to a gifted collaboration in ' +
    'exchange for 1-2 Instagram Stories.';

  var cases = [
    ['walks away', 'Thanks for sending those over! Unfortunately our budget for this ' +
                   'campaign is fully allocated, so we will not be moving forward. We will ' +
                   'keep you in mind for future campaigns. Best, Sarah'],
    ['still live', 'Thanks for the rates! Could you tell me what a bundle of 1 reel plus 3 ' +
                   'stories would come to? Best, Sarah'],
    ['wants unpaid video', 'Thanks for the rates! We do not have paid budget for this one - ' +
                   'we work on a gifted basis. We would send the full product set in exchange ' +
                   'for 1 TikTok video and 1 Instagram reel. Best, Sarah']
  ];

  cases.forEach(function (row) {
    var result = analyzeEmail_(
      cfg, 'sarah@brandagency.com', 'Re: Collaboration opportunity with GlowSkin',
      row[1], history, true    // follow-up
    );
    console.log('--- brand ' + row[0] + ' -> reply_shape "' + result.reply_shape +
                '", client_closed_door ' + result.client_closed_door + ', draft ' +
                (result.suggested_reply ? 'written' : 'NOT written'));
    console.log(JSON.stringify(result, null, 2));
  });
}
