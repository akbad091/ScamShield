// ============================================================
//  samples.js has the four example messages (from the Figma prototype).
//  They are fictional: ".example" domains can never be real websites.
//  app.js puts one of them in the text box when the user clicks an example.
// ============================================================

// This is an array (a list). The first item is number 0, not 1.
// The order matches the data-example numbers in index.html.
// Example: data-example="2" uses SAMPLES[2].
const SAMPLES = [
  // 0: fake delivery notice
  'Delivery alert: Your package is on hold. Pay a $2.49 redelivery fee today at parcel-update.example/verify.',
  // 1: suspicious prize message
  'Good news! Your number was picked for a $250 gift card. Reply YES to learn how to claim it.',
  // 2: urgent account warning
  'Account notice: Your access will end today. Confirm your sign-in details at account-check.example/verify to keep your account active.',
  // 3: a normal appointment reminder (not a scam)
  'Reminder from Northside Dental: Your cleaning is Tue, Jan 12 at 10:30 AM. Please arrive 10 minutes early.',
];
