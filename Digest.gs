/**
 * End-of-day digest - runs once daily at DIGEST_HOUR via time trigger.
 * Summarizes the day's brand inquiries and sends them to her Telegram.
 */
function sendDailyDigest() {
  var cfg = getConfig_();
  var inquiries = getTodaysInquiries_();

  var text;
  if (inquiries.length === 0) {
    text = '📭 No new brand inquiries today. Enjoy your evening!';
  } else {
    try {
      text = '📬 Brand inquiries today (' + inquiries.length + ')\n\n' +
             composeDigest_(cfg, inquiries);
    } catch (err) {
      console.error('Digest composition failed, using plain fallback: ' + err);
      text = plainDigest_(inquiries);
    }
  }

  sendTelegram_(cfg, text);
}

/** Template fallback if the Claude call fails - the digest still goes out. */
function plainDigest_(inquiries) {
  var lines = ['📬 Brand inquiries today (' + inquiries.length + ')', ''];
  inquiries.forEach(function (q, i) {
    lines.push(
      (i + 1) + '. ' + q.brand + (q.priority === 'high' ? ' ⭐' : '') +
      (q.reply_shape === 'unpaid_stories_only' ? ' 📵 draft offers Stories only' : '') +
      (q.reply_shape === 'no_reply' ? ' 🛑 closed - no draft written' : '') +
      '\n   ' + q.summary +
      '\n   Budget: ' + q.budget + ' | Deadline: ' + q.deadline +
      ' | Reply: ' + q.reply_status
    );
  });
  var drafts = inquiries.filter(function (q) { return q.reply_status === 'draft'; }).length;
  if (drafts > 0) lines.push('', '✍️ ' + drafts + ' draft(s) waiting for your approval in Gmail.');
  return lines.join('\n');
}
