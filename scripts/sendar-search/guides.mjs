export const guides = [
  {
    slug: "manual-scouting-progress",
    topic: "Manual scouting",
    title: "How to resume manual scouting in Sendar without emailing someone twice",
    summary: "Use the Pending filter to pick up where you left off. Check your mail app before you restore a contact, because Sendar records the click even if you close the draft.",
    body: `
      <h2>What does Sent mean in the manual queue?</h2>
      <p>In <strong>Sending → Manual</strong>, clicking an address asks your configured mail app to compose a message. Sendar marks the row as opened at that moment. Your mail app handles the next step. If the app never opens, or if you discard the draft, the row still appears under Sent.</p>
      <figure><figcaption>Example queue after opening two links</figcaption>
        <div class="stats"><span>All <b>8</b></span><span>Sent <b>2</b></span><span>Pending <b>6</b></span></div>
        <p>If you sent one message and closed the other draft, the queue still shows two under Sent. Only one message should appear in your mail app’s Sent folder.</p>
      </figure>
      <h2>How to continue after a refresh</h2>
      <ol>
        <li>Open Sendar in the same browser profile on the same device. Go to Sending and select Manual.</li>
        <li>Wait for the counts to finish updating. An ellipsis beside a count means more rows are loading.</li>
        <li>Choose <strong>Pending</strong>. The numbers follow the full list, so a jump from 14 to 17 means rows 15 and 16 are hidden by the filter. Select All to see them in context.</li>
        <li>Open the next address. Check the sending account, recipient, subject and any personalized fields before you send.</li>
      </ol>
      <h2>How to recover a draft you closed</h2>
      <p>Suppose you clicked row 16 just before a browser update. Look in the sending account’s Sent folder for the address and subject. In Gmail, try a search like <code>to:alex@example.com newer_than:2d</code> using the actual recipient. Check the date and the sender on the message, especially if the conversation includes several replies.</p>
      <ul>
        <li><strong>Already sent?</strong> Leave the row gray.</li>
        <li><strong>Draft still saved?</strong> Finish the existing draft and leave the row alone.</li>
        <li><strong>No draft or outgoing message?</strong> Check Outbox and Scheduled first. Once you are sure nothing is pending, find the contact under Sent and choose Restore. The row becomes clickable again.</li>
      </ul>
      <h2>What survives a refresh?</h2>
      <p>Sendar saves opened contact IDs in the browser. The current tab also remembers your mode and filter through a reload. A different device, a new browser profile or clearing site data can give you a fresh queue. If Sendar displays a storage warning, record your last reviewed row before leaving.</p>
      <p><strong>Restore all clicked</strong> resets the opened marks for the loaded contacts. It cannot recall email or erase a message from Gmail. Use it only when you intend to review the entire list again.</p>
      <p class="source">Further reading · <a href="https://support.google.com/mail/answer/7190?hl=en">Google’s guide to Gmail searches</a></p>`,
  },
  {
    slug: "clean-email-list-before-import",
    topic: "Contact management",
    title: "How to remove duplicate email addresses before importing a contact list",
    summary: "Keep the original addresses, flag likely matches in a separate column and check opt-outs before combining records. A duplicate row can contain the most important information in your list.",
    body: `
      <h2>Which contact should you keep?</h2>
      <p>Imagine a customer signs up for a workshop and later asks to stop receiving invitations. Your event spreadsheet contains the signup. A second sheet contains the opt-out. If you combine the sheets and keep the first row for each address, you can accidentally discard the opt-out.</p>
      <figure><figcaption>Example import review</figcaption>
        <table><thead><tr><th>Address</th><th>Source</th><th>Decision</th></tr></thead>
        <tbody><tr><td>lee@example.com</td><td>Registration</td><td>Hold</td></tr>
        <tr><td>lee@example.com</td><td>Opt-out</td><td>Exclude both</td></tr>
        <tr><td>jo@example.com</td><td>Requested invite</td><td>Keep once</td></tr></tbody></table>
      </figure>
      <h2>Flag duplicate rows in Google Sheets</h2>
      <p>Work on a copy. Put the original email in column A, source in B and permission status in C. Include past opt-outs in the review. Keep the original file intact so you can trace each decision.</p>
      <ol>
        <li>In D2, create a comparison key with <code>=LOWER(TRIM(A2))</code>. This catches common case and spacing differences. Keep column A for the actual address.</li>
        <li>In E2, use <code>=IF(D2="","Missing",IF(COUNTIF(D$2:D,D2)&gt;1,"Review","Single"))</code>. Fill both formulas down through the last row.</li>
        <li>Filter E to Review and sort the entire sheet by D. Check each group together. If any record shows an opt-out for that mailing, exclude the address and keep the suppression record.</li>
        <li>Review Single rows too. A unique address can still be mistyped, outdated or missing permission. Export only the contacts who requested this kind of message.</li>
      </ol>
      <h2>Should you strip dots and plus signs?</h2>
      <p>Keep them in the original address. Google ignores dots in personal Gmail usernames, while a company using its own domain can treat dotted names as different accounts. A plus tag can also tell you which signup form someone used. Keep that detail, and review possible aliases separately.</p>
      <h2>Reconcile the count before you send</h2>
      <p>Start with 120 rows. Set aside 4 missing addresses and 6 opted-out rows. If the remaining 110 include 8 extra copies, you have 102 candidates to check. Count extra copies only once. A group of three identical rows contains two extras.</p>
      <p>After importing, compare your approved total with the list you selected in Sendar. If the counts differ, inspect the missing or repeated records before importing the file again.</p>
      <p class="source">Sources · <a href="https://support.google.com/mail/answer/7436150?hl=en">How Gmail handles dots</a> · <a href="https://support.google.com/docs/answer/3093480?hl=en">Google Sheets COUNTIF</a></p>`,
  },
  {
    slug: "measure-gmail-inbox-placement",
    topic: "Deliverability",
    title: "How to measure Gmail inbox placement when a campaign says sent",
    summary: "Check where messages arrive in consenting test inboxes. Record Inbox, Spam and unresolved results separately so missing messages cannot inflate your inbox rate.",
    body: `
      <h2>What can a sending report prove?</h2>
      <p>A sending service can record a successful handoff while the receiving mailbox puts the message in Spam. A click in a manual mail queue tells you even less about delivery. To measure placement, you need an observation from the receiving side.</p>
      <p>For a small check, ask volunteers who expect the test to record the folder where each message first appears. Ask them to do this before moving it, replying or marking it as safe. Record whether they have previously exchanged mail with the sender, since a familiar contact may see different results.</p>
      <h2>Calculate the rate with missing results included</h2>
      <figure><figcaption>Illustrative test of 20 expected messages</figcaption>
        <div class="bar" role="img" aria-label="70 percent inbox, 20 percent spam, 10 percent unresolved"></div>
        <div class="stats"><span>Inbox <b>14</b></span><span>Spam <b>4</b></span><span>Unresolved <b>2</b></span></div>
        <p>14 ÷ 20 gives a <strong>70% confirmed inbox rate</strong>. Spam accounts for 20%. The remaining 10% still needs investigation.</p>
      </figure>
      <p>Dividing 14 by the 18 messages you located gives 77.8%. That answers a different question about the messages you found. Report the denominator alongside every percentage so the next test is comparable.</p>
      <h2>Does the Promotions tab count as Inbox?</h2>
      <p>Yes, when the message has the Inbox label. Count it once under Inbox and record Promotions as a separate category if that distinction matters. An archived message may retain a category after it leaves the inbox. If you cannot determine where it first arrived, mark the original placement as unknown.</p>
      <h2>Investigate a missing message</h2>
      <ol>
        <li>Ask the recipient to search Gmail using <code>in:anywhere from:sender@example.com newer_than:2d</code> with the actual sending address. Look at the individual message and timestamp.</li>
        <li>Check the sending account for a delivery failure or delay notice. Record a confirmed rejection separately from Spam.</li>
        <li>Set a cutoff for the test and record unresolved cases. Avoid resending to people who have already received the message.</li>
      </ol>
      <h2>How much can you conclude from one test?</h2>
      <p>With 20 messages, one result changes the rate by five percentage points. A small volunteer group can reveal a broken link or a delivery failure, but it cannot predict every customer’s inbox. Before expanding a mailing, review recipient permission, sender authentication and how easily people can unsubscribe.</p>
      <p class="source">Sources · <a href="https://support.google.com/a/answer/81126?hl=en">Google’s email sender guidelines</a> · <a href="https://support.google.com/mail/answer/7190?hl=en">Gmail search operators</a></p>`,
  },
];
