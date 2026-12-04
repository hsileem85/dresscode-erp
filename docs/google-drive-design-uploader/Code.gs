/**
 * DressCode ERP — Google Drive Design Uploader (Google Apps Script Web App)
 *
 * Uses your personal 5 TB Google One / Ultra Drive storage directly with ZERO
 * OAuth token expiry and ZERO Supabase Storage usage.
 *
 * Setup (2 minutes):
 * 1. Open https://script.google.com (signed in with your 5 TB Google Ultra account)
 * 2. New Project -> paste this entire file into Code.gs
 * 3. Change UPLOAD_SECRET below to any strong random password you choose
 * 4. Click Deploy -> New deployment -> Type: Web app
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 5. Authorize Drive access once, then copy the Web App URL (ends with /exec)
 * 6. Save in Supabase Secrets:
 *      supabase secrets set GOOGLE_DRIVE_UPLOAD_URL="https://script.google.com/macros/s/.../exec"
 *      supabase secrets set GOOGLE_DRIVE_UPLOAD_SECRET="YOUR_SECRET_HERE"
 *      supabase functions deploy upload-design-to-drive
 */

// Default parent folder: DressTailor/ in your Google Drive
var DEFAULT_PARENT_FOLDER_ID = '1X-hsiGRdswP4xiUbI5we1YWTSkCbCVGS';
var SUBFOLDER_NAME = 'Model_Designs';

// IMPORTANT: Change this to your own secret phrase before deploying!
var UPLOAD_SECRET = 'CHANGE_ME_DRESSCODE_DRIVE_SECRET_2026';

function getOrCreateTargetFolder_(parentFolderId) {
  var targetId = parentFolderId || DEFAULT_PARENT_FOLDER_ID;
  var parent = DriveApp.getFolderById(targetId);
  var existing = parent.getFoldersByName(SUBFOLDER_NAME);
  if (existing.hasNext()) {
    return existing.next();
  }
  return parent.createFolder(SUBFOLDER_NAME);
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function doGet() {
  return jsonOut_({
    ok: true,
    service: 'DressCode ERP Google Drive Design Uploader',
    subfolder: SUBFOLDER_NAME,
  });
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);

    if (!payload.secret || payload.secret !== UPLOAD_SECRET) {
      return jsonOut_({ ok: false, error: 'Unauthorized: invalid upload secret' });
    }

    var base64 = String(payload.base64 || '').trim();
    if (!base64) {
      return jsonOut_({ ok: false, error: 'Missing image base64 payload' });
    }

    var mimeType = String(payload.mimeType || 'image/webp').trim();
    var fileName = String(payload.fileName || 'DressCode_Design_' + Date.now() + '.webp')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .slice(0, 140);

    var bytes = Utilities.base64Decode(base64);
    var blob = Utilities.newBlob(bytes, mimeType, fileName);

    var folder = getOrCreateTargetFolder_(payload.folderId || DEFAULT_PARENT_FOLDER_ID);
    var file = folder.createFile(blob);

    // Allow direct image rendering inside DressCode ERP & printed dispatch slips
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    var fileId = file.getId();
    return jsonOut_({
      ok: true,
      fileId: fileId,
      fileName: file.getName(),
      imageUrl: 'https://lh3.googleusercontent.com/d/' + fileId + '=w1600',
      driveUrl: file.getUrl(),
      folderName: folder.getName(),
    });
  } catch (err) {
    return jsonOut_({
      ok: false,
      error: err && err.message ? String(err.message) : String(err),
    });
  }
}
