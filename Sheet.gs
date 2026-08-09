/**
 * Persistent log of every brand inquiry in a Google Sheet.
 * The sheet doubles as her lightweight brand CRM; the digest reads from it.
 */

// New columns go on the END, never in the middle: rows logged before the column
// existed keep their alignment and simply have the last cell blank.
var SHEET_HEADERS = [
  'Timestamp', 'Brand', 'Contact', 'From', 'Category', 'Deliverables',
  'Budget', 'Deadline', 'Priority', 'Rate card asked', 'Reply status',
  'Summary', 'Gmail link', 'Reply shape'
];

function getLogSheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('LOG_SPREADSHEET_ID');
  var ss;

  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create(LOG_SHEET_NAME);
    props.setProperty('LOG_SPREADSHEET_ID', ss.getId());
  }

  var sheet = ss.getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(SHEET_HEADERS);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastColumn() < SHEET_HEADERS.length) {
    // Sheet created before a column was added - relabel the header row so old
    // logs keep working instead of silently drifting out of alignment.
    sheet.getRange(1, 1, 1, SHEET_HEADERS.length).setValues([SHEET_HEADERS]);
  }
  return sheet;
}

function logInquiry_(thread, analysis, replyStatus) {
  var sheet = getLogSheet_();
  sheet.appendRow([
    new Date(),
    analysis.brand_name,
    analysis.contact_name,
    thread.getMessages()[thread.getMessageCount() - 1].getFrom(),
    analysis.category,
    analysis.deliverables,
    analysis.budget,
    analysis.deadline,
    analysis.priority,
    analysis.wants_rate_card ? 'yes' : 'no',
    replyStatus,
    analysis.summary,
    'https://mail.google.com/mail/u/0/#inbox/' + thread.getId(),
    analysis.reply_shape
  ]);
}

/** Rows logged since local midnight, as objects for the digest. */
function getTodaysInquiries_() {
  var sheet = getLogSheet_();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var values = sheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.length).getValues();
  var startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  return values
    .filter(function (row) { return row[0] instanceof Date && row[0] >= startOfDay; })
    .map(function (row) {
      return {
        brand: row[1],
        contact: row[2],
        from: row[3],
        category: row[4],
        deliverables: row[5],
        budget: row[6],
        deadline: row[7],
        priority: row[8],
        rate_card_asked: row[9],
        reply_status: row[10],
        summary: row[11],
        reply_shape: row[13]
      };
    });
}
