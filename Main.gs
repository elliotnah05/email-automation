/**
 * Inbox processor - runs every POLL_MINUTES via time trigger.
 *
 * For each new, unhandled thread:
 *   1. Skip threads she has already replied to herself.
 *   2. Classify + extract with Claude.
 *   3. Brand inquiry -> label it, log it to the sheet, and prepare a reply
 *      (draft by default; auto-send only if AUTO_SEND=true and it's a plain
 *      acknowledgment with no rate card involved).
 *   4. Everything touched gets AI/Processed so it is never handled twice.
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

  var query = 'in:inbox newer_than:2d -label:' + LABELS.PROCESSED.replace('/', '-').toLowerCase();
  // Gmail search matches label names case-insensitively with '-' for '/'.
  var threads = GmailApp.search(query, 0, MAX_THREADS_PER_RUN);

  var processedLabel = getOrCreateLabel_(LABELS.PROCESSED);
  var inquiryLabel = getOrCreateLabel_(LABELS.BRAND_INQUIRY);
  var rateCardLabel = getOrCreateLabel_(LABELS.RATE_CARD);
  var attentionLabel = getOrCreateLabel_(LABELS.NEEDS_ATTENTION);

  threads.forEach(function (thread) {
    try {
      handleThread_(cfg, ownerEmail, thread, {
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
}

function handleThread_(cfg, ownerEmail, thread, labels) {
  var messages = thread.getMessages();
  var lastMsg = messages[messages.length - 1];

  // She's already in this conversation - never auto-reply over her.
  // Only apply this check when we actually know her address: an empty
  // ownerEmail matches every sender via indexOf(""), which would skip and
  // "process" every thread without ever drafting a reply.
  if (ownerEmail) {
    var ownerHasReplied = messages.some(function (m) {
      return m.getFrom().toLowerCase().indexOf(ownerEmail) !== -1;
    });
    if (ownerHasReplied || lastMsg.getFrom().toLowerCase().indexOf(ownerEmail) !== -1) {
      thread.addLabel(labels.processed);
      return;
    }
  }

  var analysis = analyzeEmail_(cfg, lastMsg.getFrom(), lastMsg.getSubject(), lastMsg.getPlainBody());

  if (!analysis.is_brand_inquiry) {
    thread.addLabel(labels.processed);
    return;
  }

  thread.addLabel(labels.inquiry);
  if (analysis.wants_rate_card) thread.addLabel(labels.rateCard);
  if (analysis.priority === 'high') thread.addLabel(labels.attention);

  var replyStatus = prepareReply_(cfg, lastMsg, analysis);
  logInquiry_(thread, analysis, replyStatus);

  thread.addLabel(labels.processed);
}

/**
 * DRAFTS ONLY. Every reply is parked as a draft in the thread for the creator
 * to review and send herself - nothing is ever sent automatically. Auto-send is
 * intentionally disabled here regardless of the AUTO_SEND script property, so
 * flipping that property can never cause mail to go out on its own.
 */
function prepareReply_(cfg, message, analysis) {
  var options = {};

  if (analysis.wants_rate_card && cfg.rateCardFileId) {
    options.attachments = [DriveApp.getFileById(cfg.rateCardFileId).getBlob()];
  }

  message.createDraftReply(analysis.suggested_reply, options);
  return 'draft';
}

function getOrCreateLabel_(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}
