// REAL send through the Gmail API to your own inbox (no payment needed). Secrets are read from env, never printed.
// Windows PowerShell:
//   $env:ANNUITANTS_GMAIL_USER="emranannuitants@gmail.com"; $env:GMAIL_CLIENT_ID="..."; $env:GMAIL_CLIENT_SECRET="..."; $env:GMAIL_REFRESH_TOKEN="..."; $env:TEST_TO="you@gmail.com"; node test/testBankMail.js
// Mac/Linux: same variables as  VAR=value node test/testBankMail.js
const { sendBankInstruction } = require('../Utils/bankMailer');

(async () => {
  if (!process.env.TEST_TO) return console.log('Set TEST_TO to your own email first.');
  const fakePdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
  const r = await sendBankInstruction({
    to: [process.env.TEST_TO], cc: [],
    subject: 'EMRAN Gmail API test',
    html: '<p>If you see this, the Gmail API sender works. The From must be emranannuitants@gmail.com.</p>',
    attachments: [{ filename: 'test.pdf', content: fakePdf, contentType: 'application/pdf' }],
  });
  console.log(r);
})();
