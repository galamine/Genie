/**
 * Every error an operator can see, in one place. The API sends only a code and a reference; the panel shows this text.
 * Wording: say what happened, then what to do. No jargon, never any passport data.
 */
export type ErrorAction = 'retry' | 'images' | 'login' | 'support' | 'none';
interface ErrorInfo { title: string; help: string; action: ErrorAction }

export const ERRORS = {
  // Images
  SAME_IMAGE: { title: 'Same image used twice', help: 'The front page and last page are the same photo. The last page is optional: add the right photo, or leave it out.', action: 'images' },
  TWO_FRONT_PAGES: { title: 'Both images show the photo page', help: "Replace one with the passport's last page (parents' names and address), or remove it: the photo page is enough.", action: 'images' },
  NO_PHOTO_PAGE: { title: 'Passport photo page not found', help: 'Add a clear photo of the page with the picture and the two lines of <<< at the bottom.', action: 'images' },
  HEIC_FILE: { title: 'iPhone HEIC photos are not supported', help: 'Convert the photo to JPG, then add it again.', action: 'images' },
  PDF_FILE: { title: 'PDF files are not supported', help: 'Add a JPG, PNG or WebP image of the page.', action: 'images' },
  FILE_TYPE: { title: 'This file type is not supported', help: 'Add a JPG, PNG or WebP image.', action: 'images' },
  IMAGE_DAMAGED: { title: 'This image could not be opened', help: 'The file may be damaged. Take or save the photo again.', action: 'images' },
  IMAGE_TOO_LARGE: { title: 'The image is too large', help: 'Use a smaller photo of the page.', action: 'images' },
  // Account
  LOGIN_FAILED: { title: 'Wrong email or password', help: 'Check both and try again.', action: 'none' },
  LOGIN_DETAILS: { title: 'Email and password are required', help: 'Enter a valid email address and your password.', action: 'none' },
  LOGIN_LOCKED: { title: 'Too many failed attempts', help: 'Wait 15 minutes, then try again.', action: 'none' },
  SESSION_EXPIRED: { title: 'Please sign in again', help: 'Your session ended. The current applicant is still saved.', action: 'login' },
  ACCOUNT_DISABLED: { title: 'This account is not active', help: 'Ask your Genie administrator to turn it back on.', action: 'login' },
  LIMIT_REACHED: { title: 'Monthly limit reached', help: "Your organisation has used all its passport reads for this month. Contact Galamane to raise the limit.", action: 'support' },
  INVITE_INVALID: { title: 'This invite code does not work', help: 'Check it for typing mistakes. It may also have expired or been used up: ask Galamane or your company admin for a new one.', action: 'none' },
  RESET_INVALID: { title: 'This reset code does not work', help: 'Check it for typing mistakes. It works once, for 24 hours: ask your company admin or Galamane for a new one.', action: 'none' },
  EMAIL_TAKEN: { title: 'This email already has an account', help: 'Go back and sign in instead.', action: 'none' },
  SIGNUP_DETAILS: { title: 'Some details are missing', help: 'Enter your name, a valid email and a password.', action: 'none' },
  PASSWORD_WEAK: { title: 'Choose a stronger password', help: 'Use at least 10 characters. It must be new and must not contain your email name.', action: 'none' },
  PASSWORD_WRONG: { title: 'The current password is not right', help: 'Check it and try again.', action: 'none' },
  PASSWORD_MISMATCH: { title: 'The new passwords do not match', help: 'Type the same new password twice.', action: 'none' },
  COMPANY_DETAILS: { title: 'The company profile is not complete', help: 'Fill in the company name, country, contact person, phone and email.', action: 'none' },
  NOT_ALLOWED: { title: 'You do not have access to this', help: 'Ask your company admin or Galamane.', action: 'none' },
  LETTER_DETAILS: { title: 'The sponsor letter could not be saved', help: 'Use a JPG, PNG or PDF of the letter, and check that every value is on the page.', action: 'none' },
  // Agency accounts
  LEDGER_OFF: { title: 'Agency accounts are not turned on', help: 'Ask Galamane to turn them on for your company.', action: 'none' },
  LEDGER_DETAILS: { title: 'Some details are missing or not right', help: 'Check the agency, amount and date, and the passenger for a visa charge. A date cannot be in the future.', action: 'none' },
  ALREADY_BILLED: { title: 'This passenger is already billed', help: 'A passenger can have only one active charge. Your admin can correct or cancel it in the portal.', action: 'none' },
  AGENCY_EXISTS: { title: 'There is already an agency with this name', help: 'Use the one in the list, or choose another name.', action: 'none' },
  AGENCY_GONE: { title: 'This agency cannot be used', help: 'It may have been turned off. Refresh the list and choose again.', action: 'none' },
  ENTRY_GONE: { title: 'This entry can no longer be changed', help: 'It may have been cancelled or removed. Refresh the page to see the latest.', action: 'none' },
  CURRENCY_LOCKED: { title: 'The currency can no longer be changed', help: 'Amounts, usual prices or credit limits are already recorded in it.', action: 'none' },
  // Reading service
  SERVICE_SETUP: { title: 'Passport reading is not set up correctly', help: 'This is a problem on our side, not with your images. Trying again will not help. Send the details to Galamane.', action: 'support' },
  SERVICE_BUSY: { title: 'Passport reading is busy', help: 'Wait a minute, then try again. Your images are kept.', action: 'retry' },
  SERVICE_TIMEOUT: { title: 'Reading took too long', help: 'Try again. If it keeps happening, use sharper or smaller photos.', action: 'retry' },
  READ_FAILED: { title: 'The passport could not be read', help: 'Try again. If it keeps happening, retake the photos flat, sharp and without glare.', action: 'retry' },
  // General
  OFFLINE: { title: 'Cannot reach Genie', help: 'Check your internet connection, then try again. Your data is kept.', action: 'retry' },
  SLOW_CONNECTION: { title: 'Your connection is too slow', help: 'The images could not be sent in time. Try another network, such as a phone hotspot, then try again. Your images are kept.', action: 'retry' },
  BAD_REQUEST: { title: 'Genie sent something the server did not accept', help: 'Reload the extension. If it happens again, send the details to Galamane.', action: 'support' },
  SERVER_ERROR: { title: 'Something went wrong on our side', help: 'Try again in a moment. If it keeps happening, send the details to Galamane.', action: 'retry' },
  UNEXPECTED: { title: 'Something went wrong in Genie', help: 'Close and reopen the panel. If it happens again, send the details to Galamane.', action: 'support' },
} satisfies Record<string, ErrorInfo>;

export type ErrorCode = keyof typeof ERRORS;
export const isErrorCode = (c: unknown): c is ErrorCode => typeof c === 'string' && Object.hasOwn(ERRORS, c);
