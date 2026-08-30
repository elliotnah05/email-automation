/**
 * Inbox processor - runs every POLL_MINUTES via time trigger.
 *
 * For each thread needing attention:
 *   1. Skip threads where she sent the last message - she has the ball.
 *   2. Classify + extract with Claude.
 *   3. Brand inquiry -> label it, log it to the sheet, and prepare a reply
 *      (always a draft she reviews - see prepareReply_).
 *   4. Everything touched gets AI/Processed so it is never handled twice.
 *
 * First contact and follow-up run under different rules. On a brand's opening
 * email the reply always lays out her rates and the gifted-Stories alternative,
 * and never turns the work down: whether a collaboration is worth taking is her
 * decision, made when she reads the draft. Once she has replied, the thread is
 * read for whether the brand is still engaged - a live reply gets its own draft,
 * while a brand that passes or withdraws ends the thread with no draft at all
 * (reply_shape "no_reply"), still labelled, logged, and called out in the digest
 * so the skip stays visible. THREAD_STATE remembers how many messages deep each
 * thread was handled, so a follow-up is handled once and not re-handled on every
 * poll.
 */
function processInbox() {
  var cfg = getConfig_();
  // Her address comes from the OWNER_EMAIL Script Property, not from
  // Session.getActiveUser()/getEffectiveUser(): the former returns "" under a
  // trigger on consumer Gmail (which used to make every thread look like she
  // had already replied - see handleThread_), and the latter throws unless the
  // userinfo.email OAuth scope is granted. Reading a property is deterministic
  // and needs no extra scope.
  var ownerEmail = (cfg.ownerEmail || '').toLowerCase();

  var recent = 'in:inbox newer_than:2d ';
  // Pass 1: mail we have never touched. Pass 2: brand threads we have already
  // engaged with, which carry AI/Processed and so are invisible to pass 1.
  var threads = GmailApp
    .search(recent + '-label:' + labelQuery_(LABELS.PROCESSED), 0, MAX_THREADS_PER_RUN)
    .concat(GmailApp.search(recent + 'label:' + labelQuery_(LABELS.BRAND_INQUIRY), 0, MAX_THREADS_PER_RUN));

  var processedLabel = getOrCreateLabel_(LABELS.PROCESSED);
  var inquiryLabel = getOrCreateLabel_(LABELS.BRAND_INQUIRY);
  var rateCardLabel = getOrCreateLabel_(LABELS.RATE_CARD);
  var attentionLabel = getOrCreateLabel_(LABELS.NEEDS_ATTENTION);

  var state = loadThreadState_();
  var seen = {};

  threads.forEach(function (thread) {
    var id = thread.getId();
    if (seen[id]) return;  // in both result sets
    seen[id] = true;

    try {
      handleThread_(cfg, ownerEmail, thread, state, {
        processed: processedLabel,
        inquiry: inquiryLabel,
        rateCard: rateCardLabel,
        attention: attentionLabel
      });
    } catch (err) {
      // Leave the thread unprocessed so the next run retries it; flag it so
      // a persistently failing thread is still visible in the inbox.
      console.error('Failed on thread "' + thread.getFirstMessageSubject() + '": ' + err);
      thread.addLabel(attentionLabel);
    }
  });

  saveThreadState_(state);
}

function handleThread_(cfg, ownerEmail, thread, state, labels) {
  var messages = thread.getMessages();
  var lastMsg = messages[messages.length - 1];
  var threadId = thread.getId();

  // Only apply the owner checks when we actually know her address: an empty
  // ownerEmail matches every sender via indexOf(""), which would skip and
  // "process" every thread without ever drafting a reply.
  if (ownerEmail && lastMsg.getFrom().toLowerCase().indexOf(ownerEmail) !== -1) {
    // She sent the last message - the ball is with them, nothing to draft.
    thread.addLabel(labels.processed);
    return;
  }

  // Already drafted at this depth. Without this the poll would replace the
  // draft every 10 minutes, including drafts she has edited or deleted.
  if (state[threadId] && state[threadId].n >= messages.length) return;

  // Has she already replied on this thread? First contact and follow-up run
  // under different rules (see analyzeEmail_), so the caller decides it from the
  // thread rather than leaving the model to infer it from the quoted history.
  // Two deliberate choices here:
  //   - Guard on ownerEmail, as the check above does: indexOf("") matches every
  //     sender, which would mark every thread a follow-up.
  //   - Without OWNER_EMAIL we cannot tell her messages from theirs, so fall
  //     back to "first contact" rather than counting messages. A brand that
  //     sends two emails before she answers is still a first contact, and
  //     guessing wrong in that direction would let the model decline or silently
  //     skip an opening inquiry - the one thing it must never do. The cost of
  //     the safe guess is only that a real follow-up gets the rates again.
  var isFollowUp = !!ownerEmail && messages.slice(0, -1).some(function (m) {
    return m.getFrom().toLowerCase().indexOf(ownerEmail) !== -1;
  });

  var analysis = analyzeEmail_(
    cfg, lastMsg.getFrom(), lastMsg.getSubject(), lastMsg.getPlainBody(),
    threadHistory_(cfg, messages, ownerEmail), isFollowUp
  );

  if (!analysis.is_brand_inquiry) {
    thread.addLabel(labels.processed);
    return;
  }

  thread.addLabel(labels.inquiry);
  if (analysis.wants_rate_card) thread.addLabel(labels.rateCard);
  if (analysis.priority === 'high') thread.addLabel(labels.attention);

  var replyStatus = prepareReply_(cfg, lastMsg, analysis);
  logInquiry_(thread, analysis, replyStatus);

  state[threadId] = { n: messages.length, t: Date.now() };
  thread.addLabel(labels.processed);
}

/**
 * The thread so far, oldest first, as context for the reply. Only the last few
 * messages and a slice of each body - enough to see what was already offered
 * without paying for the full quoted-reply pile-up.
 */
function threadHistory_(cfg, messages, ownerEmail) {
  var earlier = messages.slice(0, -1).slice(-4);
  if (earlier.length === 0) return '';

  return earlier.map(function (m) {
    var mine = ownerEmail && m.getFrom().toLowerCase().indexOf(ownerEmail) !== -1;
    return 'From: ' + (mine ? cfg.creatorName + ' (her own earlier reply)' : m.getFrom()) + '\n' +
           m.getPlainBody().slice(0, 1200);
  }).join('\n\n--\n\n');
}

/** Gmail search matches label names case-insensitively with '-' for '/'. */
function labelQuery_(name) {
  return name.replace(/\//g, '-').toLowerCase();
}

/**
 * How deep each thread has been handled: { threadId: { n: messageCount, t: ms } }.
 * One Script Property holding JSON - entries are only useful while a thread can
 * still show up in the newer_than:2d search, so anything older is dropped.
 */
function loadThreadState_() {
  var raw = PropertiesService.getScriptProperties().getProperty('THREAD_STATE');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (err) {
    console.error('THREAD_STATE was unreadable, starting fresh: ' + err);
    return {};
  }
}

function saveThreadState_(state) {
  var cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
  var kept = {};
  Object.keys(state).forEach(function (id) {
    if (state[id] && state[id].t > cutoff) kept[id] = state[id];
  });
  PropertiesService.getScriptProperties().setProperty('THREAD_STATE', JSON.stringify(kept));
}

/**
 * DRAFTS ONLY. Every reply is parked as a draft in the thread for the creator
 * to review and send herself - nothing is ever sent automatically. Auto-send is
 * intentionally disabled here regardless of the AUTO_SEND script property, so
 * flipping that property can never cause mail to go out on its own.
 *
 * Returns the reply status recorded in the log sheet. Two values mean no draft
 * was created: "no reply - brand closed the thread" (deliberate) and
 * "skipped - model returned no reply text" (a fault worth chasing).
 */
function prepareReply_(cfg, message, analysis) {
  // The brand has closed the conversation - it ends here and nothing is
  // drafted. The thread is still labelled and logged by the caller and the
  // digest lists it under its own heading, so a skipped thread stays visible
  // rather than vanishing the way the old owner-email bug made them vanish.
  if (analysis.reply_shape === 'no_reply') {
    return 'no reply - brand closed the thread';
  }

  // A shape that should have produced text but did not. Draft nothing rather
  // than an empty reply, and say so loudly: this is a model failure, not a
  // decision, and it should never pass unnoticed.
  if (!analysis.suggested_reply) {
    console.warn('Empty suggested_reply on shape "' + analysis.reply_shape +
                 '" from ' + message.getFrom() + ' - no draft written.');
    return 'skipped - model returned no reply text';
  }

  var options = {};

  // The rate card rides along whenever the reply actually quotes rates. On a
  // first contact that is unconditional and does not wait for wants_rate_card:
  // every opening reply puts her rates in front of the brand rather than
  // offering to send them later. The unpaid-Stories and acknowledgement shapes
  // never carry it - neither of those replies quotes a price.
  if (cfg.rateCardFileId &&
      (analysis.reply_shape === 'first_contact' || analysis.reply_shape === 'rate_request')) {
    options.attachments = [DriveApp.getFileById(cfg.rateCardFileId).getBlob()];
  }

  var replyText = analysis.suggested_reply;
  // Gmail renders replies as HTML, which collapses the plain-text newlines in
  // replyText into a single run. Supply an htmlBody so her line breaks and
  // blank lines between paragraphs are preserved (escape HTML first, then turn
  // each newline into <br>).
  options.htmlBody = replyText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');

  message.createDraftReply(replyText, options);
  return 'draft';
}

function getOrCreateLabel_(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}
