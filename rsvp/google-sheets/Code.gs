const RSVP_SPREADSHEET_ID = '1AgTrvDRpX5lrpjZYmMPKU5KYtOuPXpf11t2Rl1atoQA';
const RSVP_TAB = 'Wedding RSVP Replies';
const RSVP_HEADERS = ['Received at', 'Name', 'Party size', 'Submission ID', 'Email', 'Phone'];
const RSVP_CONTACT_COLUMNS = 2;

function doGet() {
  return rsvpJson_({ service: 'wedding-rsvp', acceptsContact: true });
}

function doPost(event) {
  const body = event?.postData?.contents;
  if (typeof body !== 'string' || body.length > 1500) {
    return rsvpJson_({ ok: false });
  }

  let input;
  try {
    input = JSON.parse(body);
  } catch (error) {
    return rsvpJson_({ ok: false });
  }

  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const email = typeof input?.email === 'string' ? input.email.trim() : '';
  const phone = typeof input?.phone === 'string' ? input.phone.trim() : '';
  const guests = input?.guests;
  const requestId = input?.requestId;
  if (!name || name.length > 100 || !Number.isInteger(guests) || guests < 1 ||
      guests > 30 || typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId)) {
    return rsvpJson_({ ok: false });
  }
  if ((email && (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email))) ||
      (phone && (phone.length > 50 || !/\d/.test(phone) || /[\r\n]/.test(phone)))) {
    return rsvpJson_({ ok: false });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) {
    return rsvpJson_({ ok: false });
  }
  try {
    const book = SpreadsheetApp.openById(RSVP_SPREADSHEET_ID);
    const tab = book.getSheetByName(RSVP_TAB) || book.insertSheet(RSVP_TAB);
    const lastRow = tab.getLastRow();
    if (lastRow === 0) {
      tab.appendRow(RSVP_HEADERS);
      tab.setFrozenRows(1);
    } else {
      const headers = tab.getRange(1, 1, 1, RSVP_HEADERS.length).getValues()[0];
      const contactStart = RSVP_HEADERS.length - RSVP_CONTACT_COLUMNS;
      const contactHeaders = headers.slice(contactStart);
      const legacy = headers.slice(0, contactStart).every((heading, column) =>
        heading === RSVP_HEADERS[column]) && contactHeaders.every(heading => heading === '') &&
        tab.getLastColumn() === contactStart;
      if (legacy) {
        tab.getRange(1, contactStart + 1, 1, RSVP_CONTACT_COLUMNS)
          .setValues([RSVP_HEADERS.slice(contactStart)]);
      } else if (RSVP_HEADERS.some((heading, column) => headers[column] !== heading)) {
        throw new Error('The RSVP response columns have been renamed.');
      }
    }

    // Retrying the same submission after a lost response must not add a second row.
    const alreadySaved = lastRow > 1 && tab.getRange(2, 4, lastRow - 1, 1)
      .createTextFinder(requestId).matchEntireCell(true).findNext();
    if (!alreadySaved) {
      // Store guest-supplied text literally, including international numbers.
      tab.appendRow([new Date(), "'" + name, guests, requestId,
        email ? "'" + email : '', phone ? "'" + phone : '']);
      SpreadsheetApp.flush();
    }
    return rsvpJson_({ ok: true, requestId, acceptsContact: true });
  } catch (error) {
    console.error('RSVP could not be saved.', error.message);
    return rsvpJson_({ ok: false });
  } finally {
    lock.releaseLock();
  }
}

function rsvpJson_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
