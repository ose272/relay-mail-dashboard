# Sendar inbox-management verification video

Current owner-supplied recording: https://youtu.be/Et0QnWs9wZ8. Signed-out availability and video content remain to be confirmed; the agent has not watched this recording.

Updated 1 December 2026. Record the current deployed interface at https://sendar.com.de. This guide does not authorize an agent to send email, share credentials or submit a review. Only use accounts, conversations and test recipients you control.

## Prepare

1. In project sendar-515813, match Data Access to the deployed flows: identity scopes openid/userinfo.email/userinfo.profile, plus gmail.modify for mailbox access. Remove redundant gmail.send and gmail.readonly if present. Select Email client and use GOOGLE_VERIFICATION_FIELDS.md for the scope explanation.
2. The current Gmail review allowlist permits support.sendar@gmail.com and stephenedeh22@gmail.com for Sendar login. These approved workspaces can connect other Gmail mailboxes that their owner explicitly authorizes through Google. Other Sendar users remain blocked. Arrange separate reviewer access with Google before claiming reviewers can access all features. Do not share Gmail passwords, recovery codes, client JSON, OAuth tokens or cookies.
3. Prepare a disposable conversation and a controlled recipient. To demonstrate choosing between senders, a second authorized mailbox must be connected through Google first; do not claim a one-mailbox recording proves a two-account flow. Do not bypass the current review gate.
4. If old permissions remain, disconnect and revoke only the test mailbox's Sendar grant, then show fresh consent. Do not disturb the separate Relay Mail app-password accounts.
5. Use English screens/narration or clear English captions. Do not hide app identity, scope names, consent or any unverified-app screen. Avoid recording passwords and private customer data.

## Record, about 5-8 minutes

1. Open the public homepage, Privacy, Terms and deletion information signed out. Say: Sendar helps users manage multiple connected Gmail inboxes from one interface, add contacts, compose individual messages from a chosen mailbox and reply to conversations. Campaigns and bulk sending are disabled in this release.
2. Show signing into Sendar, then separately Accounts -> Connect Google mailbox. Show the full consent flow, app name and gmail.modify permission. Signing in alone does not grant Gmail access. Explain what the Gmail permission enables.
3. Show the connected account and sync. Open a controlled conversation, show messages from both sides including Sent-side context, and submit one authorized reply. Confirm its result in Gmail and refresh/sync Sendar. Explain that replies use the conversation's receiving mailbox.
4. Open Contacts -> Add contact. Enter a controlled email, optional name and company/store. Click the saved name/email, show the From selector, enter a subject and individual message, choose the authorized mailbox and send. Show the received result and Sent folder. Explain that Sendar does not automatically distribute messages among connected accounts. Do not show file import, campaigns, campaign drafts, open-rate analytics or bulk sending as currently available.
5. With a disposable conversation, demonstrate read/unread, archive/unarchive and confirmed Move to Trash. Explain that Trash is not immediate permanent deletion. If demonstrating optional Spam sync, use a controlled example and show the option accurately.
6. Show Accounts -> Disconnect and Settings -> Delete account, including their confirmations. Use a disposable account if completing deletion; otherwise say you are showing the confirmation rather than claiming deletion occurred. Explain that disconnect removes stored authorization and attempts revocation; deleting Sendar does not remove Gmail's existing messages. Minimal pseudonymous send usage remains until the rolling 10-hour window expires and hourly cleanup runs.
7. Show the privacy page's data access/use, Google/Cloudflare processing, token encryption, retention/deletion, prohibited advertising/AI uses and Limited Use statement. Do not call these disclosures proof of a completed CASA assessment.

## Upload and review

Upload as Public or Unlisted on YouTube, without age/sign-in restrictions; verify the link signed out. Include every OAuth client assigned to the project that uses the submitted flows. Replace the old Console video link only after the new video is ready. Keep the current request pending rather than using a placeholder link or claiming the old recording matches.

Before replying to Google's email, resolve reviewer access and confirm the actual CASA status. Google describes security assessment as the final step of restricted-scope review and says the team will contact you when it is time to initiate it. Sendar stores restricted Gmail data server-side; disabling campaigns does not eliminate assessment requirements.

References: https://developers.google.com/workspace/gmail/api/auth/scopes and https://support.google.com/cloud/answer/13465431.
