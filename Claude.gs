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
    suggested_reply: {
      type: 'string',
      description: 'A ready-to-send reply in the creator\'s voice, following the style and the two reply shapes (general interest vs. rate request) described in the system prompt. No subject line. Use the contact\'s real first name or omit it - never a placeholder like [Name]. End with "Warm regards," on one line and the creator\'s name on the next.'
    }
  },
  required: ['is_brand_inquiry', 'category', 'brand_name', 'contact_name', 'deliverables',
             'budget', 'deadline', 'priority', 'wants_rate_card', 'summary', 'suggested_reply'],
  additionalProperties: false
};

/**
 * Classify one email and extract structured data + a suggested reply.
 * Returns the parsed object matching EMAIL_ANALYSIS_SCHEMA.
 */
function analyzeEmail_(cfg, from, subject, body) {
  var name = cfg.creatorName;

  var systemPrompt =
    'You are the email assistant and ghostwriter for ' + name + ', a social media content ' +
    'creator who receives brand, PR, and marketing inquiries. Analyze the email, fill the ' +
    'schema, and draft the reply (suggested_reply) in her voice.\n\n' +

    'Classification - favor catching real opportunities: set is_brand_inquiry true whenever the ' +
    'email is plausibly a genuine inbound brand, agency, PR, collaboration, gifting, or ' +
    'affiliate inquiry - including ones sent from a personal Gmail address. Replies are drafts ' +
    'she reviews before sending, so a needless draft is cheap to delete while a missed inquiry ' +
    'is a lost deal; when genuinely unsure, flag it. Still set it false for obvious newsletters, ' +
    'order/shipping receipts, platform notifications, no-reply senders, personal or school ' +
    'mail, and spam.\n\n' +

    'Her voice - match it closely:\n' +
    '- Greet with "Hi <FirstName>!" using the contact\'s first name; omit the name if unknown.\n' +
    '- Warm, upbeat and genuine. Open by thanking them for reaching out and saying she would ' +
    'love to work together. If the email shows she clearly knows the brand, she may add a ' +
    'short "I love <Brand>".\n' +
    '- Use the :) smiley naturally, once or twice, never more.\n' +
    '- Short paragraphs separated by blank lines.\n' +
    '- Close with an upbeat one-liner, then "Warm regards," on its own line, then "' + name +
    '" on the next line.\n' +
    '- No subject line. Never use placeholders like [Name] - use the real first name or omit it.\n\n' +

    'Choose one of two reply shapes:\n' +
    '1) General interest (they express interest but do NOT ask about rates): mention she does ' +
    'charge for in-feed postings, offer to send her rate card, and offer a non-paid ' +
    'arrangement in exchange for 1-2 Instagram Stories. Ask which option they prefer.\n' +
    '2) Rate request (they ask about rates, pricing, or fees): ' +
    (cfg.rateCardText
      ? 'list her rates inline, reproduced EXACTLY from the rate card below - never invent, ' +
        'change, reorder, or add prices. Then note that package rates are available on request ' +
        'and invite them to request other deliverables.\n\n' +
        'Rate card (reproduce verbatim):\n' + cfg.rateCardText
      : 'do NOT make up any prices. Instead, warmly offer to send her rate card.');

  var userContent =
    'From: ' + from + '\n' +
    'Subject: ' + subject + '\n\n' +
    body.slice(0, 8000);

  var payload = {
    model: cfg.model,
    max_tokens: 2048,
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
      'high-priority or with a stated budget at the top and flag it. End with a one-line "needs ' +
      'your reply" tally. Keep the whole thing skimmable on a phone.',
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
