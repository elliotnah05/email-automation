/**
 * Claude API calls via raw HTTP (UrlFetchApp).
 * Uses structured outputs (output_config.format) so classification always
 * returns valid JSON matching the schema below.
 */

var ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

var EMAIL_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    is_brand_inquiry: {
      type: 'boolean',
      description: 'True only for genuine brand/PR/marketing/collaboration inquiries. False for newsletters, receipts, personal mail, platform notifications, spam.'
    },
    category: {
      type: 'string',
      enum: ['rates_request', 'paid_collab', 'gifting_pr', 'event_invite', 'affiliate', 'other'],
      description: 'Best-fit category when is_brand_inquiry is true; use "other" otherwise.'
    },
    brand_name: { type: 'string', description: 'Brand or agency name, or "unknown".' },
    contact_name: { type: 'string', description: 'Name of the person writing, or "unknown".' },
    deliverables: { type: 'string', description: 'What they are asking for (e.g. "1 IG reel + 3 stories"), or "not specified".' },
    budget: { type: 'string', description: 'Any budget/compensation mentioned, verbatim if possible, or "not mentioned".' },
    deadline: { type: 'string', description: 'Any deadline or campaign timing mentioned, or "not mentioned".' },
    priority: {
      type: 'string',
      enum: ['high', 'normal', 'low'],
      description: 'high = named budget, big brand, or time-sensitive; low = mass outreach / low effort.'
    },
    wants_rate_card: {
      type: 'boolean',
      description: 'True if they explicitly ask about rates, pricing, fees, or a rate card.'
    },
    summary: { type: 'string', description: 'One sentence: who is asking for what.' },
    reply_shape: {
      type: 'string',
      enum: ['decline_unpaid_infeed', 'rate_request', 'general_interest', 'acknowledgement', 'none'],
      description: 'Which of the reply shapes in the system prompt suggested_reply follows. Decide this before writing the reply. Use "none" only when is_brand_inquiry is false.'
    },
    suggested_reply: {
      type: 'string',
      description: 'A ready-to-send reply in the creator\'s voice, following the style rules and the chosen reply_shape. No subject line. Use the contact\'s real first name or omit it - never a placeholder like [Name]. End with "Warm regards," on one line and the creator\'s name on the next.'
    }
  },
  required: ['is_brand_inquiry', 'category', 'brand_name', 'contact_name', 'deliverables',
             'budget', 'deadline', 'priority', 'wants_rate_card', 'summary', 'reply_shape',
             'suggested_reply'],
  additionalProperties: false
};

/**
 * Classify one email and extract structured data + a suggested reply.
 * `history` is the earlier traffic on the thread (empty for first contact); it
 * matters for follow-ups, where the decline case usually only becomes visible
 * once you can see the options she already sent.
 * Returns the parsed object matching EMAIL_ANALYSIS_SCHEMA.
 */
function analyzeEmail_(cfg, from, subject, body, history) {
  var name = cfg.creatorName;

  var systemPrompt =
    'You are the email assistant and ghostwriter for ' + name + ', a social media content ' +
    'creator who receives brand, PR, and marketing inquiries. Analyze the email, fill the ' +
    'schema, and draft the reply (suggested_reply) in her voice.\n\n' +

    'Classification - favor catching real opportunities: set is_brand_inquiry true whenever the ' +
    'email is plausibly a genuine inbound brand, agency, PR, collaboration, gifting, or ' +
    'affiliate inquiry - including ones sent from a personal Gmail address. Replies are drafts ' +
    'she reviews before sending, so a needless draft is cheap to delete while a missed inquiry ' +
    'is a lost deal; when genuinely unsure, flag it. Also set it true for professional mail she ' +
    'would want to answer even though no deal is on the table - invitations to events, launches, ' +
    'previews and anniversaries, press invites, and community or ambassador invitations (use ' +
    'category "event_invite"). is_brand_inquiry is what decides whether a draft gets written at ' +
    'all, so anything she would reply to by hand belongs here. Still set it false for obvious ' +
    'newsletters, order/shipping receipts, platform notifications, no-reply senders, personal or ' +
    'school mail, and spam.\n\n' +

    'Her voice - match it closely:\n' +
    '- Greet with "Hi <FirstName>!" using the contact\'s first name. When you cannot tell their ' +
    'name, write "Hi there!" - never a bare "Hi!" and never a placeholder.\n' +
    '- Warm and genuine, but restrained. Rapport-building stays minimal: the greeting plus a ' +
    'line like "Thank you so much for reaching out - I\'d love to work together :)" is all the ' +
    'warmth she wants before getting to the point.\n' +
    '- NO compliments about the brand, its products, its founders, or its achievements. Never ' +
    'write lines like "I love that <Brand> is making stylish eyewear so accessible" or ' +
    '"congrats on being the #1 night cream on Amazon, that\'s amazing!". She deletes these ' +
    'every single time - flattery is the main thing she strips out of drafts.\n' +
    '- Never invent a connection, history, opinion or feeling she has not stated, e.g. "I\'m ' +
    'honoured to have been part of the <X> journey". You only know what is in the email.\n' +
    '- Do not repeat their own details back at them: dates, deadlines, links, prices, ' +
    'deliverable lists, campaign timing, product descriptions. She has read the email; ' +
    'restating it is filler.\n' +
    '- Plain connective phrasing. Prefer "As I do charge for in-feed postings..." and ' +
    '"Alternatively, ...". Avoid soft preambles such as "Just so you know", "Just to share how ' +
    'I usually work", "That said", "I wanted to mention".\n' +
    '- Use ":)" naturally, once or twice at most; "☺️" occasionally in friendlier non-deal replies.\n' +
    '- Short paragraphs separated by blank lines. Three short paragraphs is a normal reply and ' +
    'four is a long one. When in doubt, cut.\n' +
    '- Add a closing line only when it does real work - asking for a decision or naming a next ' +
    'step, e.g. "Let me know which option works best for you!". Cut celebratory sign-offs like ' +
    '"Congratulations on 21 wonderful years, and I can\'t wait to reconnect with everyone there!".\n' +
    '- End with "Warm regards," on its own line, then "' + name + '" on the next line.\n' +
    '- No subject line. Never use placeholders like [Name] - use the real first name or omit it.\n\n' +

    'Pick exactly one reply_shape, then write suggested_reply to match it. Test them in this ' +
    'order and take the first that fits:\n\n' +

    '1) "decline_unpaid_infeed" - they state or clearly imply there is no payment (unpaid, ' +
    'experience-based exchange, gifted-only, barter, product-for-post) AND they want in-feed ' +
    'deliverables: a TikTok post, an Instagram in-feed post, reel, or collab post. Applies ' +
    'whether this is their first email or a reply after she has already shared her options. ' +
    'Decline warmly and briefly - no counter-offer, no mention of rates, no rate card. Follow ' +
    'this template closely:\n' +
    '     "Thank you for your response, I completely understand. Hopefully we can work together ' +
    'next time when our interests better align. Feel free to reach out again anytime!"\n' +
    '   Open with "Thank you so much for reaching out" instead when it is their first email. ' +
    'Note: an unpaid offer asking only for 1-2 Instagram Stories is NOT a decline - use shape 3.\n\n' +

    '2) "rate_request" - they ask about rates, pricing, or fees: ' +
    (cfg.rateCardText
      ? 'list her rates inline, reproduced EXACTLY from the rate card below - never invent, ' +
        'change, reorder, or add prices. Then note that package rates are available on request ' +
        'and invite them to request other deliverables.\n\n' +
        '   Rate card (reproduce verbatim):\n' + cfg.rateCardText + '\n\n'
      : 'do NOT make up any prices. Instead, offer to send her rate card.\n\n') +

    '3) "general_interest" - they are interested but have not asked about rates. Say she does ' +
    'charge for in-feed postings and offer the rate card, then offer the alternative of a ' +
    'gifted collaboration in exchange for 1-2 Instagram Stories, and ask which they prefer. ' +
    'Model:\n' +
    '     "As I do charge for in-feed postings, let me know if this is something you would be ' +
    'open to exploring and I\'d love to send over my rate card.\n\n' +
    '     Alternatively, I\'m also open to a gifted collaboration in exchange for 1-2 Instagram ' +
    'Stories, if you\'d prefer to start that way."\n\n' +

    '4) "acknowledgement" - anything else she would simply answer: event invitations, RSVPs, ' +
    'introductions, general questions. Thank them, accept or answer, and stop - two or three ' +
    'sentences. Promise nothing the email did not ask for. Never claim she has already done ' +
    'something; if there is an RSVP or sign-up link, write "I\'ll RSVP through the link!". ' +
    'Model:\n' +
    '     "Thank you so much for reaching out and considering me :) I would love to celebrate ' +
    'this milestone with you all.\n\n     I\'ll RSVP through the link! See you there ☺️"\n\n' +

    'Use "none" for reply_shape only when is_brand_inquiry is false; suggested_reply can then ' +
    'be an empty string.';

  var userContent =
    (history
      ? 'Earlier messages on this thread, oldest first (context only - do not reply to these):\n' +
        history + '\n\n---\n\nReply to this latest message:\n'
      : '') +
    'From: ' + from + '\n' +
    'Subject: ' + subject + '\n\n' +
    body.slice(0, 8000);

  var payload = {
    model: cfg.model,
    // Headroom so adaptive thinking (on by default on Sonnet/Fable models)
    // can't eat the budget and truncate the JSON reply.
    max_tokens: 4096,
    system: systemPrompt,
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: EMAIL_ANALYSIS_SCHEMA }
    },
    messages: [{ role: 'user', content: userContent }]
  };

  return JSON.parse(callClaude_(cfg, payload));
}

/**
 * Compose the end-of-day digest text from the day's logged inquiries.
 * Returns plain text suitable for a Telegram message.
 */
function composeDigest_(cfg, inquiries) {
  var payload = {
    model: cfg.model,
    max_tokens: 1500,
    system:
      'You write a short end-of-day briefing for a content creator, delivered on Telegram. ' +
      'Plain text only - no markdown syntax, emojis are fine. For each inquiry give one compact ' +
      'entry: brand, what they want, budget if mentioned, deadline if mentioned. Put anything ' +
      'high-priority or with a stated budget at the top and flag it. Call out any entry whose ' +
      'reply_shape is "decline_unpaid_infeed" - the draft turns that one down, so she should ' +
      'read it before sending. End with a one-line "needs your reply" tally. Keep the whole ' +
      'thing skimmable on a phone.',
    output_config: { effort: 'low' },
    messages: [{
      role: 'user',
      content: 'Today\'s brand inquiries as JSON:\n' + JSON.stringify(inquiries, null, 2)
    }]
  };

  return callClaude_(cfg, payload);
}

/** Low-level request. Returns the concatenated text blocks of the response. */
function callClaude_(cfg, payload) {
  var response = UrlFetchApp.fetch(ANTHROPIC_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01'
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  var code = response.getResponseCode();
  var bodyText = response.getContentText();
  if (code !== 200) {
    throw new Error('Claude API error ' + code + ': ' + bodyText.slice(0, 500));
  }

  var data = JSON.parse(bodyText);
  if (data.stop_reason === 'refusal') {
    throw new Error('Claude declined the request (stop_reason: refusal).');
  }

  var text = data.content
    .filter(function (b) { return b.type === 'text'; })
    .map(function (b) { return b.text; })
    .join('');
  if (!text) throw new Error('Claude returned no text content. stop_reason: ' + data.stop_reason);
  return text;
}
