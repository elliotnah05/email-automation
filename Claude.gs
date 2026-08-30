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
      enum: ['first_contact', 'rate_request', 'unpaid_stories_only', 'acknowledgement',
             'no_reply', 'none'],
      description: 'Which reply shape from the system prompt suggested_reply follows. Decide this before writing the reply. Use "no_reply" when the brand has ended the conversation and nothing should be sent; "none" only when is_brand_inquiry is false.'
    },
    client_closed_door: {
      type: 'boolean',
      description: 'True only when the brand latest message withdraws, passes, or otherwise ends the conversation so that no reply is warranted. Always false on a first contact.'
    },
    suggested_reply: {
      type: 'string',
      description: 'A ready-to-send reply in the creator\'s voice, following the style rules and the chosen reply_shape. No subject line. Use the contact\'s real first name or omit it - never a placeholder like [Name]. End with "Warm regards," on one line and the creator\'s name on the next. Empty string when reply_shape is "no_reply" or "none".'
    }
  },
  required: ['is_brand_inquiry', 'category', 'brand_name', 'contact_name', 'deliverables',
             'budget', 'deadline', 'priority', 'wants_rate_card', 'summary', 'reply_shape',
             'client_closed_door', 'suggested_reply'],
  additionalProperties: false
};

/**
 * Classify one email and extract structured data + a suggested reply.
 * `history` is the earlier traffic on the thread (empty for first contact).
 * `isFollowUp` says whether she has already replied here; the caller decides it
 * from the thread rather than letting the model infer it, because the two cases
 * have different rules. On a first contact the model may never turn work down -
 * that call is hers. On a follow-up it may end the thread with no draft at all
 * when the brand has walked away.
 * Returns the parsed object matching EMAIL_ANALYSIS_SCHEMA.
 */
function analyzeEmail_(cfg, from, subject, body, history, isFollowUp) {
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

    'This email is ' + (isFollowUp
      ? 'a FOLLOW-UP: ' + name + ' has already replied on this thread and the brand has ' +
        'written back.'
      : 'a FIRST CONTACT: ' + name + ' has not replied on this thread yet.') + '\n\n' +

    'Pick exactly one reply_shape, then write suggested_reply to match it. Take the first ' +
    'shape that fits.\n\n' +

    'ON A FIRST CONTACT you may only use "first_contact" or "acknowledgement". Never turn ' +
    'an opportunity down on the opening email: whether a collaboration is worth taking is ' +
    'her call, not yours, and she makes it when she reads the draft. "unpaid_stories_only" ' +
    'and "no_reply" are FORBIDDEN on a first contact - including when the brand says up ' +
    'front that the collaboration is unpaid, gifted-only, barter, or experience-based. Put ' +
    'her rates and her alternative in front of them and let them answer.\n\n' +

    '1) "first_contact" - the opening message of any genuine brand, agency, PR, ' +
    'collaboration, gifting, or affiliate inquiry. Give them all four of these, in order:\n' +
    '   - the greeting, then one warm line: "Thank you so much for reaching out - I\'d love ' +
    'to work together :)"\n' +
    '   - her rates: ' + (cfg.rateCardText
      ? 'lead with "As I do charge for in-feed postings, here are my rates:", then ' +
        'reproduce the rate card at the end of this prompt EXACTLY, then note that ' +
        'package rates are available on request.\n'
      : 'say "As I do charge for in-feed postings, I\'d love to send over my rate card." ' +
        'Do NOT invent, guess, or imply any prices.\n') +
    '   - the alternative, as its own paragraph: "Alternatively, I\'m also open to a gifted ' +
    'collaboration - 1-2 Instagram Stories in exchange for product or account credit."\n' +
    '   - a closing line asking them to pick: "Let me know which option works best for ' +
    'you!"\n' +
    '   Both options appear in every first_contact reply - whether or not they asked about ' +
    'rates, and whether or not they have already called the collaboration unpaid.\n\n' +

    'ON A FOLLOW-UP, first read their latest message and decide whether the conversation is ' +
    'still alive.\n\n' +

    '2) "no_reply" - they have closed the door. They pass, withdraw, say the budget does ' +
    'not work, say they are going another direction, say they will keep her in mind for next ' +
    'time, or otherwise end the conversation without asking anything of her. A bare ' +
    'acknowledgement that needs nothing back ("noted, thanks!") counts too. Set ' +
    'client_closed_door true, leave suggested_reply as an empty string, and stop - no draft ' +
    'is written and the thread ends here. Do not write a courtesy sign-off; she does not ' +
    'need the last word on a dead thread.\n' +
    '   Do NOT use this shape while they are still engaging. A counter-offer, a question, a ' +
    'negotiation, a request for more detail, or a yes are all live conversations.\n\n' +

    '3) "unpaid_stories_only" - they want video or in-feed deliverables (a TikTok post, an ' +
    'Instagram reel, an in-feed video, or a collab post) with no payment - unpaid, ' +
    'gifted-only, barter, or experience-based. Do NOT decline and do NOT close the door: she ' +
    'still wants this collaboration, just not on those deliverables. Name plainly what she ' +
    'cannot do unpaid, then offer what she can - an Instagram Story - and let them answer. ' +
    'No rates and no rate card here; the conversation has moved off paid work. Two short ' +
    'paragraphs. Model:\n' +
    '     "Thank you for getting back to me! Unfortunately I\'m not able to do TikTok or ' +
    'Instagram videos and reels on an unpaid basis.\n\n     I would be happy to do an ' +
    'Instagram Story in exchange for product or account credit though, if that works on your ' +
    'end :)"\n' +
    '   If they are already asking only for Instagram Stories there is nothing to push back ' +
    'on - that is the arrangement she offers, so use shape 5 and accept it.\n\n' +

    '4) "rate_request" - a follow-up asking about rates, pricing, or fees: ' +
    (cfg.rateCardText
      ? 'list her rates inline, reproduced EXACTLY from the rate card at the end of this ' +
        'prompt - never invent, change, reorder, or add prices. Then note that package ' +
        'rates are available on request and invite them to request other ' +
        'deliverables.\n\n'
      : 'do NOT make up any prices. Instead, offer to send her rate card.\n\n') +

    '5) "acknowledgement" - any other live message she would simply answer: event ' +
    'invitations, RSVPs, introductions, general questions, or a brand agreeing to the ' +
    'gifted-Stories arrangement. Use it on a first contact too when there is no deal on the ' +
    'table at all, such as a pure invitation. Thank them, accept or answer, and stop - two ' +
    'or three sentences. Promise nothing the email did not ask for. Never claim she has ' +
    'already done something; if there is an RSVP or sign-up link, write "I\'ll RSVP through ' +
    'the link!". Model:\n' +
    '     "Thank you so much for reaching out and considering me :) I would love to ' +
    'celebrate this milestone with you all.\n\n     I\'ll RSVP through the link! See you ' +
    'there ☺️"\n\n' +

    '6) "none" - is_brand_inquiry is false. Leave suggested_reply as an empty string.\n\n' +

    'Set client_closed_door true for shape 2 and false for every other shape.' +
    (cfg.rateCardText
      ? '\n\nRATE CARD - reproduce these lines verbatim wherever a shape calls for her ' +
        'rates. These are the only prices that exist:\n' + cfg.rateCardText
      : '');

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
      'reply_shape is "unpaid_stories_only" - that draft turns down the unpaid video work and ' +
      'offers an Instagram Story instead, so she should read it before sending. Put any entry whose reply_shape is "no_reply" under a separate ' +
      'short heading "Closed - no draft written": the brand ended the conversation, so nothing ' +
      'is sitting in her drafts and this briefing is the only place she will see it. End with a ' +
      'one-line "needs your reply" tally counting only the entries that do have a draft. Keep ' +
      'the whole thing skimmable on a phone.',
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
