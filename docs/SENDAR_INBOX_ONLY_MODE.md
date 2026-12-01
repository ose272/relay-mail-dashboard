# Sendar inbox-management release

Campaigns, bulk sending, reusable campaign drafts, campaign analytics and marketing import controls are retained in source but disabled. The customer interface provides Overview, Inbox, Contacts, Accounts and Settings. Individual contact messages and replies keep their persistent outbox, rolling limits, provider holds and duplicate protections.

Customer backend bulk features default off unless SENDAR_CAMPAIGNS_ENABLED is explicitly 1. The production configuration leaves that opt-in unset. Preparation, public campaign endpoints, the scheduler selection and dispatch all gate campaign work. Existing queued campaign deliveries and usage history are preserved, not deleted or silently completed. Previously in-flight messages may finish; stale results still become uncertain. Frontend BULK_FEATURES_ENABLED is false and campaign polling is suspended. Re-enabling requires a deliberate backend opt-in and frontend change.

The separate legacy owner dashboard is unaffected. Public descriptions distinguish current inbox features from retained historical campaign records. Google review materials should reflect this release's actual visible functionality.
