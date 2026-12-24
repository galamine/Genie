// Clicking the toolbar icon opens the side panel. Applicant data in storage.session must be readable
// by the panel only (default access level: trusted extension contexts), never by content scripts.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
