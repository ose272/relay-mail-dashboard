# Sendar Google verification video

Record the final deployed Sendar interface at https://sendar.com.de using English consent screens. Use only mailboxes and contacts you control and have permission to use for this demonstration. This guide does not authorize the coding agent to send mail or submit a verification response.

## Before recording

1. In Google Auth Platform for project `sendar-515813`, open Data Access. Remove redundant `gmail.send` and any `gmail.readonly` entry. Keep `gmail.modify` and the identity permissions used by sign-in (`openid`, `userinfo.email`, `userinfo.profile`). The app now requests only `openid`, `email` and `gmail.modify` for mailbox connections; profile is used by Google sign-in separately. `gmail.modify` includes sending. Update its justification to mention unified inbox, context from Sent messages, replies, read/archive actions, confirmed Trash and permission-based campaigns.
2. Keep the same OAuth web client. Do not show its client secret, downloaded JSON, browser cookies, tokens, app passwords, private client mail or billing information in the video. Google reviewers must be able to see the app identity, consent screen and requested permissions; do not blur those details.
3. Use `support.sendar@gmail.com` for both Sendar sign-in and the connected Google mailbox, matching the current review gate. Create a small demonstration contact file using only your own opted-in test addresses. For marketing consent, record the real business name, actual consent source and date. Never invent evidence or use real customer lists for the demonstration.
4. Disconnect/revoke only the demonstration mailbox's Sendar grant if a fresh consent screen is needed, then reconnect during recording. Existing grants can retain old scopes, so a fresh review grant helps the visible permission list match the minimized request. Do not disconnect the separate Relay Mail app-password accounts.
5. Arrange reviewer access before saying the app is fully accessible. The current Gmail features are allowlisted to the designated review user. A Sendar demo login is distinct from a Gmail password. Never share your Gmail password, recovery codes or OAuth JSON. Ask Google which reviewer identity/access method they require if their own account needs allowlisting.

## Suggested recording, about 6–9 minutes

### 1. Introduce the app

Open the public homepage, Privacy and Terms links without signing in. Say:

> Sendar helps users manage their connected Gmail accounts from one interface. They can import contacts for easy access, read and reply to conversations, and manage customer relationships. Users may also send permission-based marketing to contacts who opted in to receive messages from their business.

Explain that Sendar is independent of Google and does not operate a standalone mail service as part of this submission.

### 2. Show sign-in and mailbox consent separately

Sign in to Sendar. Open Accounts and click Connect Google mailbox. Show the full Google consent flow in English, including the app name and Gmail modification permission. If Google displays the unverified-app screen for your test grant, include it rather than editing it out. Explain that signing in identifies the Sendar user; connecting a mailbox separately grants Gmail access.

Complete consent and show the connected mailbox in Accounts. Do not capture passwords or secret values. Do not claim that the app has public approval already.

### 3. Demonstrate the email-client functions

Use a test conversation with messages on both sides. Sync Inbox, open the conversation, show the Sent-side context, and reply to your own test address from the dashboard. Show the message in Gmail and the response in Sendar after syncing. Demonstrate mark read, archive, and confirmed Move to Trash using a disposable test conversation. Explain that Trash is not immediate permanent deletion.

### 4. Demonstrate contacts and consent

Import a tiny file as contacts for reference. Show it in Contacts and explain that this does not enroll contacts in campaigns. Then import your test contacts with business-specific marketing consent: business, source/reference, date and confirmation. Show the recorded evidence in the batch list. Clarify that these are owner-supplied records, not independent proof verified by Sendar.

### 5. Demonstrate authorized sending and unsubscribe

Create a small draft and start a campaign to only your controlled, opted-in test recipients. Show the sender, recipient and actual delivery result. Explain caps, provider holds and uncertainty protection. Do not claim a send acknowledgment proves Inbox placement.

In the received message, show the visible unsubscribe footer. Open it: GET displays a confirmation and does not change preferences. Click Unsubscribe, show the saved result, and demonstrate that the contact is marked Unsubscribed in Contacts. Explain that queued/future campaigns to that address are blocked and reimport does not remove the suppression. Alternatively demonstrate the Contacts unsubscribe action. Do not start a large campaign merely to prove the block.

### 6. Demonstrate user control

Show Disconnect under Accounts and Delete account under Settings. Use a disposable Sendar account if actually deleting it; otherwise show the confirmation step and explain it accurately. Disconnect removes saved authorization tokens and attempts grant revocation; it does not erase Gmail or retract sent messages. Account deletion removes the workspace, with minimal pseudonymous quota timestamps retained until the ten-hour window expires and hourly cleanup runs.

## Upload and submission

Upload the video to YouTube as Unlisted or Public. Do not use Private, age restrictions, or a sign-in-required sharing setting. Open its link in a signed-out/private browser to confirm that Google can watch it. Set clear English narration or captions. Include every OAuth client assigned to the submitted project that actually uses these flows; verify the Console client inventory yourself rather than assuming only one exists.

Replace the old demo link in Google Auth Platform with this recording. Check that Branding URLs, scope justification and visible behavior match. Reply to Google's existing email thread with the new link and factual changes after arranging reviewer access. Do not claim CASA or a security assessment is complete: it has not been completed by this implementation. Google's guidance requires assessment for server-side storage/transmission of restricted Gmail data unless an applicable exemption is confirmed.

References: [Google verification video requirements](https://support.google.com/cloud/answer/13464321), [Gmail scope descriptions and assessment requirement](https://developers.google.com/workspace/gmail/api/auth/scopes).
