# Sendar verification fields - inbox-management release

Prepared 1 December 2026 for project sendar-515813 (534327752832). These are replacement fields, not a record of changes saved in Google Console. Browser access failed in this session. Do not submit with unresolved reviewer access, an outdated demo or an untrue completion statement.

## Branding

Keep the verified Sendar name and current logo.
- Support and developer contact: support.sendar@gmail.com
- Homepage: https://sendar.com.de
- Privacy: https://sendar.com.de/privacy
- Terms: https://sendar.com.de/terms
- Authorized domain: sendar.com.de
- Account deletion information: https://sendar.com.de/delete-account

Do not create another OAuth client or change working redirect URIs for this copy update.

## Data Access

Keep openid, https://www.googleapis.com/auth/userinfo.email and https://www.googleapis.com/auth/userinfo.profile for sign-in, and https://www.googleapis.com/auth/gmail.modify for mailbox access. The deployed sign-in flow requests openid email profile. Mailbox connection requests openid email gmail.modify. These are separate user actions.

Remove redundant gmail.send and gmail.readonly entries if they are still present in the Console. Do not add permanent-delete, contacts, calendar, full-mail or other unused scopes. Manual entry of contacts does not use the Google Contacts API. Existing Google grants can retain older scopes until the demonstration user revokes and reconnects their own grant.

Intended feature: **Email client**. Email backup/takeout and email reporting/monitoring are not the current product. Email productivity is unnecessary for describing this release; avoid claiming unsupported features.

### Gmail modification scope justification (791/1000 characters)

Sendar is an email client for managing multiple user-connected Gmail inboxes in one interface. gmail.modify is used to display incoming and Sent-folder conversation messages, send an individual message from the mailbox explicitly selected by the user, reply from the conversation's mailbox, mark conversations read or unread, archive or unarchive them, and move user-selected conversations to Trash after confirmation. Optional Spam synchronization helps users find misplaced replies. Read-only access cannot update read/archive state or move messages to Trash; metadata-only access cannot display message bodies. gmail.modify includes sending, so a separate gmail.send scope is unnecessary. Sendar does not permanently delete Gmail messages. Campaign and bulk-sending features are disabled.

### Additional info (969/1000 characters)

Sendar (project sendar-515813) is a unified Gmail client. Users connect each mailbox separately from signing in, choose the sender for each individual contact message, and reply from the mailbox associated with a conversation. Campaigns, bulk sending, automatic distribution, marketing imports and campaign analytics are disabled. The current homepage, privacy policy and terms at https://sendar.com.de describe the inbox-management release. Gmail tokens are encrypted before storage on Cloudflare; workspace access is authenticated and scoped to its owner. Google API data is not sold, used for advertising or AI/ML training, or transferred to third-party AI/ML services. Users can disconnect mailboxes and delete their Sendar account. Our privacy policy includes the Google API Services User Data Policy Limited Use statement. Demo: https://youtu.be/Et0QnWs9wZ8. Reviewer access and CASA status must be addressed separately; we do not claim a completed security assessment.

This Additional info text accurately identifies unresolved review work. Once access/video/CASA arrangements are confirmed, replace its final sentence with their actual status or instructions. Never paste a Gmail password, OAuth client secret, refresh token, session cookie or downloaded credential JSON.

## Demo video field

Current owner-supplied demo: https://youtu.be/Et0QnWs9wZ8. Paste this URL into the Console demo video field, replacing the previous recording. The browser fetch could not retrieve the video, so its contents and signed-out visibility have not been verified by the agent. Confirm Public or Unlisted visibility and that the recording shows the current interface before submitting.

## Checklist against Google's supplied email

| Requirement | Evidence / next step |
|---|---|
| Least privilege and scope matching | Code uses gmail.modify for required read/send/modify actions; manually verify and minimize Console entries and fresh consent. |
| Production-ready/user benefit | Deployed inbox-only UI, per-mailbox sender choice, replies, manual contact entry, sync and mailbox actions; 215 automated tests passed before this documentation update. Record real controlled end-to-end use. |
| Scope justification | Replacement text above matches currently enabled actions. |
| Accessible hosting and consent visibility | New video must be Public/Unlisted, viewable signed out, and show full English OAuth consent and each assigned OAuth client. |
| Active credentials, zero auth blockers and clear integration access | Still unresolved: Gmail demo access is restricted to support.sendar@gmail.com and stephenedeh22@gmail.com. Arrange an approved reviewer identity and app-only access method; do not send Gmail credentials. A Sendar login alone does not bypass this gate. |
| Data access/use | Privacy describes identity, encrypted Gmail tokens, synchronized conversations, direct-send content and contacts. |
| Data transfer | Google handles Gmail/identity; Cloudflare hosts app processing/storage. Public privacy describes providers. |
| Data protection | HTTPS, authenticated workspace ownership checks, encrypted tokens and salted password hashes are implemented; this is not an independent security certification. |
| Data retention/deletion | Public privacy describes disconnect, account deletion and minimal pseudonymous usage retention until the 10-hour window expires plus hourly cleanup. Historical campaign records remain private; bulk execution is disabled. |
| Prohibited data uses/transfers/AI | Policy prohibits sale/ads, AI/ML training and third-party AI/ML transfer of Google API data. No such feature is represented as part of this release. |
| Allowed use case/disclosure | Present the actual email client, individual sends and mailbox controls. Campaign execution is blocked in the API, scheduler and dispatcher; retained code/history must not be described as deleted. |
| Limited Use | Public privacy contains the Google API Services User Data Policy Limited Use statement. |
| CASA | Not completed. Restricted gmail.modify data is stored server-side, so follow Google's assessment instructions; inbox-only branding does not remove this requirement. |

## Sources

- https://developers.google.com/workspace/gmail/api/auth/scopes
- https://support.google.com/cloud/answer/13463073
- https://support.google.com/cloud/answer/13465431
- Google's checklist supplied by the owner on 1 December 2026.
