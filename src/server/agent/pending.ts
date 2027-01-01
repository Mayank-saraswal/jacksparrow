import { connector, DispatchBlocked } from "@/server/scale/scope";
import "server-only";
import type { Acknowledgment } from "./effects";

import { getTenant, getOrgTenant } from "@/server/scale/tenant";
import { z } from "zod";
import { actionBinding } from "./binding";
import { sendEmail } from "@/server/agent/execute";
import { getMailProvider, resolveMailPlugin } from "@/server/mail/provider";
import { resolveIssueTracker } from "@/server/issues/provider";
import { resolveTaskProvider, taskProviderFor } from "@/server/tasks/provider";
import { resolveSupportProvider } from "@/server/support/provider";
import {
  resolveZoomMeeting,
  resolveTeamsMeeting,
} from "@/server/meetings/provider";
import { injectMeetingIntoDescription } from "@/lib/meeting-link";
import { bookPrimaryEvent, primaryBooking } from "./calendar-receipt";
import { createGoogleCalendarEvent } from "@/server/calendar/google-event";
import { hasFeature, orgOwner } from "@/server/billing/entitlements";
import { audit } from "@/server/audit";
import { inngest } from "@/inngest/client";
import { db } from "@/server/db";
import {
  sendEmailSchema,
  sharedReplySchema,
  slackReplySchema,
  createEventSchema,
  deleteEventSchema,
  respondInviteSchema,
  bulkArchiveSchema,
  bulkLabelSchema,
  snoozeThreadSchema,
  scheduleSendSchema,
  hubspotLogEmailSchema,
  hubspotCreateTaskSchema,
  notionCreatePageSchema,
  notionAppendBlockSchema,
  linearCreateIssueSchema,
  jiraCreateIssueSchema,
  taskCreateSchema,
  supportCreateTicketSchema,
  supportReplyTicketSchema,
  supportUpdateTicketSchema,
  PENDING_KINDS,
  OPERATION_PATH,
  summarizePendingAction,
  confirmationCopy,
  aggregateBulkResults,
  summarizeBulkResult,
  type BulkOutcome,
  type PendingKind,
} from "@/lib/pending-kinds";
import { markdownToBlocks } from "@/lib/notion-markdown";

/**
 * Server-side execution for PendingActions. The pure pieces (schemas, kind
 * registry, draft summaries, confirmation copy, bulk aggregation) live in
 * `@/lib/pending-kinds`; this module adds only the side-effectful executor used
 * by the web approval tray and the Telegram/WhatsApp handlers — keeping copy +
 * execution identical everywhere.
 */

export {
  sendEmailSchema,
  sharedReplySchema,
  slackReplySchema,
  createEventSchema,
  deleteEventSchema,
  respondInviteSchema,
  bulkArchiveSchema,
  bulkLabelSchema,
  snoozeThreadSchema,
  scheduleSendSchema,
  hubspotLogEmailSchema,
  hubspotCreateTaskSchema,
  notionCreatePageSchema,
  notionAppendBlockSchema,
  linearCreateIssueSchema,
  jiraCreateIssueSchema,
  taskCreateSchema,
  supportCreateTicketSchema,
  supportReplyTicketSchema,
  supportUpdateTicketSchema,
  PENDING_KINDS,
  OPERATION_PATH,
  summarizePendingAction,
  confirmationCopy,
  type PendingKind,
};

/** Verifies the actor may perform an org-level integration write. */
async function assertOrgWriteAllowed(
  userId: string,
  orgId: string,
  feature: "crm" | "issueTracker" | "meetings" | "support",
): Promise<void> {
  const member = await db.membership.findUnique({
    where: { orgId_userId: { orgId, userId } },
    select: { id: true },
  });
  if (!member) throw new Error("Not a member of this organization");
  const allowed = await hasFeature(orgOwner(orgId), feature);
  if (!allowed) throw new Error("Your plan does not include this integration");
}

interface HubspotSearchResponse {
  results?: { id?: string | number }[];
}

/** First HubSpot object id from a search response, as a number, or null. */
function firstHubspotId(res: unknown): number | null {
  const results = (res as HubspotSearchResponse).results ?? [];
  const raw = results[0]?.id;
  if (raw == null) return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isNaN(n) ? null : n;
}

/** Executes an approved pending action against Corsair. */
export { DispatchBlocked };

export async function executePendingAction(
  userId: string,
  kind: string,
  payload: unknown,
  actionId: string,
  binding: string,
  deadline: Date,
  calls?: { writes: number; reads: number },
  current?: () => Promise<boolean>,
): Promise<Acknowledgment> {
  const tenant = getTenant(userId);
  async function authorized() {
    if (
      deadline <= new Date() ||
      (await actionBinding(userId, kind, payload)) !== binding ||
      (current && !(await current())) ||
      deadline <= new Date()
    )
      throw Error("Authorization changed");
  }
  // Never switch accounts across the commit-to-provider boundary. Keep
  // the later checks for adapters that do preparatory reads of their own.
  try {
    if (kind !== "send_email") await authorized();
  } catch {
    throw new DispatchBlocked("Authorization changed before dispatch");
  }
  switch (kind) {
    case "send_email": {
      const res = await sendEmail(
        userId,
        payload,
        actionId,
        binding,
        deadline,
        calls,
        current,
        authorized,
      );
      return {
        summary: res.summary,
        reference: res.id ?? undefined,
        verified: Boolean(calls?.reads),
      };
    }
    case "create_event": {
      const booking = primaryBooking(payload);
      if (booking)
        return {
          ...(await bookPrimaryEvent(
            userId,
            actionId,
            binding,
            booking,
            async () =>
              deadline > new Date() && (!current || (await current())),
          )),
          verified: true,
          reference: actionId,
        };
      const p = createEventSchema.parse(payload);
      const tz = p.timeZone ?? "UTC";

      // Google Meet: created natively on the Google Calendar event via the
      // Calendar API (conferenceData) — link lands on the event, the invite is
      // sent to attendees, and everyone's calendar updates. Works for any
      // Google/Gmail user with no extra integration.
      if (p.meetingProvider === "meet") {
        const result = await createGoogleCalendarEvent(userId, {
          calendarId: p.calendarId,
          summary: p.summary,
          description: p.description,
          location: p.location,
          startDateTime: p.start,
          endDateTime: p.end,
          timeZone: tz,
          attendees: p.attendees,
          withMeet: true,
        });
        if (!result.id?.trim()) throw Error("Missing Calendar receipt");
        const link = result.meetLink ? " with Google Meet link" : "";
        return { summary: `Created event "${p.summary}"${link}` };
      }

      // Teams: the meeting is intrinsic to a Microsoft calendar event, so we
      // create it natively in Outlook (Graph auto-provisions the Teams link).
      if (p.meetingProvider === "teams") {
        const resolved = await resolveTeamsMeeting(userId);
        if (!resolved.ok) {
          throw new Error(
            "Connect your Microsoft (Outlook) account to create Teams meetings",
          );
        }
        const result = await resolved.createEvent({
          subject: p.summary,
          body: p.description,
          location: p.location,
          startIso: p.start,
          endIso: p.end,
          timeZone: tz,
          attendees: p.attendees,
        });
        const link = result.joinUrl ? " with Teams link" : "";
        return { summary: `Created event "${p.summary}"${link}` };
      }

      // Zoom: create a standalone meeting first (so a failure aborts before the
      // event), then embed its join link into the Google calendar event.
      let description = p.description;
      if (p.meetingProvider === "zoom") {
        const resolved = await resolveZoomMeeting(userId);
        if (!resolved.ok) throw new Error("zoom is not connected");
        const durationMinutes =
          Math.round(
            (new Date(p.end).getTime() - new Date(p.start).getTime()) / 60000,
          ) || 30;
        const meeting = await resolved.create({
          topic: p.summary,
          startTime: p.start,
          durationMinutes: Math.max(15, durationMinutes),
        });
        description = injectMeetingIntoDescription(description, meeting);
      }

      const created = await connector(
        "calendar",
        "write",
        () =>
          tenant.googlecalendar.api.events.create({
            calendarId: p.calendarId,
            sendUpdates: p.attendees.length > 0 ? "all" : "none",
            event: {
              summary: p.summary,
              description,
              location: p.location,
              start: { dateTime: p.start, timeZone: tz },
              end: { dateTime: p.end, timeZone: tz },
              attendees: p.attendees.map((email) => ({ email })),
            },
          }),
        authorized,
      );
      if (!created.id?.trim() || created.status === "cancelled")
        throw Error("Unverified Calendar receipt");
      const suffix = p.meetingProvider === "zoom" ? " with zoom link" : "";
      return { summary: `Created event "${p.summary}"${suffix}` };
    }
    case "delete_event": {
      const p = deleteEventSchema.parse(payload);
      await connector(
        "calendar",
        "write",
        () =>
          tenant.googlecalendar.api.events.delete({
            calendarId: p.calendarId,
            id: p.eventId,
            sendUpdates: "all",
          }),
        authorized,
      );
      return { summary: `Deleted event ${p.eventId}` };
    }
    case "respond_invite": {
      const p = respondInviteSchema.strict().parse(payload);
      await authorized();
      let eventId = p.eventId;
      if (!eventId && p.iCalUID) {
        const found = await connector(
          "calendar",
          "read",
          () => {
            if (calls) calls.reads++;
            return tenant.googlecalendar.api.events.getMany({
              calendarId: p.calendarId,
              iCalUID: p.iCalUID,
            });
          },
          authorized,
        );
        if (
          found.items?.length !== 1 ||
          found.nextPageToken ||
          found.items[0]?.iCalUID !== p.iCalUID
        )
          throw Error("Ambiguous invitation");
        eventId = found.items[0]?.id ?? undefined;
      }
      if (!eventId) throw new Error("Event not found for RSVP");

      const existing = await connector(
        "calendar",
        "read",
        () => {
          if (calls) calls.reads++;
          return tenant.googlecalendar.api.events.get({
            calendarId: p.calendarId,
            id: eventId,
          });
        },
        authorized,
      );
      const own = existing.attendees?.filter((a) => a.self);
      if (
        existing.id !== eventId ||
        existing.status === "cancelled" ||
        own?.length !== 1 ||
        (p.iCalUID && existing.iCalUID !== p.iCalUID)
      )
        throw Error("Invitation changed");
      if (own[0]?.responseStatus === p.response)
        return { summary: "RSVP already matches" };
      const attendees = (existing.attendees ?? []).map((a) =>
        a.self ? { ...a, responseStatus: p.response } : a,
      );
      try {
        await connector(
          "calendar",
          "write",
          () => {
            if (calls) calls.writes++;
            return tenant.googlecalendar.api.events.update({
              calendarId: p.calendarId,
              id: eventId,
              sendUpdates: "all",
              event: {
                summary: existing.summary,
                description: existing.description,
                location: existing.location,
                start: existing.start,
                end: existing.end,
                attendees,
              },
            });
          },
          authorized,
        );
      } catch (error) {
        if (error instanceof DispatchBlocked) throw error;
        /* Read back once. Never replay a possibly committed update. */
      }
      const check = await connector(
        "calendar",
        "read",
        () => {
          if (calls) calls.reads++;
          return tenant.googlecalendar.api.events.get({
            calendarId: p.calendarId,
            id: eventId,
          });
        },
        authorized,
      );
      const self = check.attendees?.filter((a) => a.self);
      if (
        check.id !== eventId ||
        check.status === "cancelled" ||
        check.iCalUID !== existing.iCalUID ||
        self?.length !== 1 ||
        self[0]?.responseStatus !== p.response
      )
        throw Error("RSVP unverified");
      await authorized();
      return { summary: "RSVP verified · " + p.response };
    }
    case "shared_reply": {
      const p = sharedReplySchema.parse(payload);
      const inbox = await db.sharedInbox.findUnique({
        where: { id: p.sharedInboxId },
        select: { orgId: true, plugin: true },
      });
      if (!inbox) throw new Error("Shared inbox not found");
      // Verify the acting user belongs to the inbox's org before sending.
      const member = await db.membership.findUnique({
        where: { orgId_userId: { orgId: inbox.orgId, userId } },
        select: { id: true },
      });
      if (!member) throw new Error("Not a member of this organization");

      const provider = getMailProvider(
        inbox.plugin === "outlook" ? "outlook" : "gmail",
        { kind: "org", orgId: inbox.orgId },
      );
      await provider.send({
        to: p.to,
        cc: p.cc,
        subject: p.subject,
        body: p.body,
        threadId: p.threadId,
        inReplyTo: p.inReplyTo,
      });

      await db.assignmentEvent.create({
        data: {
          sharedInboxId: p.sharedInboxId,
          threadId: p.threadId,
          actorUserId: userId,
          kind: "replied",
          meta: { to: p.to },
        },
      });
      return { summary: `Replied from shared inbox to ${p.to.join(", ")}` };
    }
    case "slack_reply": {
      const p = slackReplySchema.strict().parse(payload);
      const member = await db.membership.findUnique({
        where: { orgId_userId: { orgId: p.orgId, userId } },
        select: { id: true },
      });
      if (!member) throw new Error("Not a member of this organization");
      const orgTenant = getOrgTenant(p.orgId);
      await authorized();
      if (calls) calls.writes++;
      const posted = await orgTenant.slack.api.messages.post({
        channel: p.channel,
        text: p.text,
        ...(p.threadTs ? { thread_ts: p.threadTs } : {}),
      });
      z.object({
        ok: z.literal(true),
        channel: z.literal(p.channel),
        ts: z.string().regex(/^\d{1,20}\.\d{1,12}$/),
      }).parse(posted);
      return { summary: "Slack message sent", reference: posted.ts };
    }
    case "bulk_archive": {
      const p = bulkArchiveSchema.parse(payload);
      const ref = { kind: "user", userId } as const;
      const provider = getMailProvider(await resolveMailPlugin(ref), ref);
      const outcomes: BulkOutcome[] = [];
      for (const id of p.threadIds) {
        try {
          await provider.archive(id);
          outcomes.push({ id, ok: true });
        } catch (err) {
          outcomes.push({
            id,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      const result = aggregateBulkResults(outcomes);
      return { summary: summarizeBulkResult("Archived", result) };
    }
    case "bulk_label": {
      const p = bulkLabelSchema.parse(payload);
      const ref = { kind: "user", userId } as const;
      const provider = getMailProvider(await resolveMailPlugin(ref), ref);
      const add = p.addLabels ?? [];
      const remove = p.removeLabels ?? [];
      const outcomes: BulkOutcome[] = [];
      for (const id of p.threadIds) {
        try {
          await provider.modifyLabels(id, add, remove);
          outcomes.push({ id, ok: true });
        } catch (err) {
          outcomes.push({
            id,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      const result = aggregateBulkResults(outcomes);
      return { summary: summarizeBulkResult("Labeled", result) };
    }
    case "snooze_thread": {
      const p = snoozeThreadSchema.parse(payload);
      const wakeAt = new Date(p.snoozeUntil);
      if (wakeAt.getTime() < Date.now() - 60_000) {
        throw new Error("Snooze time must be in the future");
      }
      await db.user.upsert({
        where: { id: userId },
        create: { id: userId },
        update: {},
      });
      const row = await db.snoozedThread.upsert({
        where: { userId_threadId: { userId, threadId: p.threadId } },
        create: {
          userId,
          threadId: p.threadId,
          corsairEntityId: p.threadId,
          snoozeUntil: wakeAt,
          status: "snoozed",
        },
        update: { snoozeUntil: wakeAt, status: "snoozed", wokenAt: null },
      });
      const ref = { kind: "user", userId } as const;
      const provider = getMailProvider(await resolveMailPlugin(ref), ref);
      await provider.archive(p.threadId);
      await inngest.send({
        name: "thread/snooze.created",
        data: { snoozeId: row.id, userId },
      });
      return {
        summary: `Snoozed until ${new Date(p.snoozeUntil).toISOString()}`,
      };
    }
    case "schedule_send": {
      const p = scheduleSendSchema.parse(payload);
      const sendAt = new Date(p.sendAt);
      if (sendAt.getTime() < Date.now() - 60_000) {
        throw new Error("Scheduled time must be in the future");
      }
      await db.user.upsert({
        where: { id: userId },
        create: { id: userId },
        update: {},
      });
      const { sendAt: _omit, ...draft } = p;
      void _omit;
      const row = await db.scheduledEmail.create({
        data: {
          userId,
          binding,
          draftPayload: draft,
          sendAt,
          status: "scheduled",
        },
      });
      // The minute sweep recovers a lost dispatch from the scheduled row.
      await inngest
        .send({
          name: "email/scheduled.send",
          data: { scheduledId: row.id, userId },
        })
        .catch(() => undefined);
      return {
        reference: row.id,
        summary: `Scheduled email to ${p.to.join(", ")}`,
      };
    }
    case "hubspot_log_email": {
      const p = hubspotLogEmailSchema.parse(payload);
      await assertOrgWriteAllowed(userId, p.orgId, "crm");
      const orgTenant = getOrgTenant(p.orgId);
      const found = await orgTenant.hubspot.api.contacts.search({
        query: p.contactEmail,
        limit: 1,
        properties: ["email", "firstname", "lastname"],
      });
      const contactId = firstHubspotId(found);
      const ts = p.occurredAt ? new Date(p.occurredAt).getTime() : Date.now();
      await orgTenant.hubspot.api.engagements.create({
        engagement: { type: "NOTE", timestamp: ts, active: true },
        associations: contactId ? { contactIds: [contactId] } : {},
        metadata: { body: `${p.subject}\n\n${p.body}`.slice(0, 65000) },
      });
      audit(
        { userId, orgId: p.orgId, actorType: "agent" },
        "integration.crm_logged",
        {
          targetType: "hubspot_contact",
          targetId: p.contactEmail,
          meta: { threadId: p.threadId },
        },
      );
      return { summary: `Logged email to HubSpot contact ${p.contactEmail}` };
    }
    case "hubspot_create_task": {
      const p = hubspotCreateTaskSchema.parse(payload);
      await assertOrgWriteAllowed(userId, p.orgId, "crm");
      const orgTenant = getOrgTenant(p.orgId);
      const found = await orgTenant.hubspot.api.contacts.search({
        query: p.contactEmail,
        limit: 1,
        properties: ["email"],
      });
      const contactId = firstHubspotId(found);
      const ts = p.dueDate ? new Date(p.dueDate).getTime() : Date.now();
      await orgTenant.hubspot.api.engagements.create({
        engagement: { type: "TASK", timestamp: ts, active: true },
        associations: contactId ? { contactIds: [contactId] } : {},
        metadata: {
          subject: p.title,
          body: p.notes ?? "",
          status: "NOT_STARTED",
        },
      });
      audit(
        { userId, orgId: p.orgId, actorType: "agent" },
        "integration.task_created",
        {
          targetType: "hubspot_contact",
          targetId: p.contactEmail,
        },
      );
      return { summary: `Created HubSpot task "${p.title}"` };
    }
    case "notion_create_page": {
      const p = notionCreatePageSchema.parse(payload);
      const userTenant = getTenant(userId);
      const children = markdownToBlocks(p.contentMarkdown);
      const parent = p.parentId
        ? { type: "page_id" as const, page_id: p.parentId }
        : { type: "workspace" as const, workspace: true };
      const arg = {
        parent,
        properties: {
          title: { title: [{ text: { content: p.title } }] },
        },
        children,
      };
      await authorized();
      if (calls) calls.writes++;
      const res = (await userTenant.notion.api.pages.createPage(
        arg as unknown as Parameters<
          typeof userTenant.notion.api.pages.createPage
        >[0],
      )) as { id?: string; url?: string };
      const receipt = z.object({ id: z.string().uuid() }).parse(res);
      return {
        reference: receipt.id,
        summary: `Created Notion page "${p.title}"${res.url ? ` — ${res.url}` : ""}`,
      };
    }
    case "notion_append_block": {
      const p = notionAppendBlockSchema.parse(payload);
      const userTenant = getTenant(userId);
      const children = markdownToBlocks(p.contentMarkdown);
      const arg = { block_id: p.pageId, children };
      await authorized();
      if (calls) calls.writes++;
      const added = await userTenant.notion.api.blocks.appendBlock(
        arg as unknown as Parameters<
          typeof userTenant.notion.api.blocks.appendBlock
        >[0],
      );
      const receipt = z
        .object({
          results: z
            .array(z.object({ id: z.string().uuid() }))
            .length(children.length)
            .min(1),
        })
        .parse(added);
      return {
        reference: receipt.results[0]!.id,
        summary: `Appended content to Notion page ${p.pageId}`,
      };
    }
    case "linear_create_issue": {
      const p = linearCreateIssueSchema.parse(payload);
      await assertOrgWriteAllowed(userId, p.orgId, "issueTracker");
      const resolved = await resolveIssueTracker(p.orgId, "linear");
      if (!resolved.ok) throw new Error("Linear is not connected");
      const created = await resolved.provider.createIssue({
        target: p.teamId,
        title: p.title,
        description: p.description,
        priority: p.priority,
        assigneeId: p.assigneeId,
      });
      audit(
        { userId, orgId: p.orgId, actorType: "agent" },
        "integration.issue_created",
        {
          targetType: "linear_issue",
          targetId: created.identifier ?? created.id,
        },
      );
      return {
        summary: `Created Linear issue "${p.title}"${
          created.identifier ? ` (${created.identifier})` : ""
        }`,
      };
    }
    case "jira_create_issue": {
      const p = jiraCreateIssueSchema.parse(payload);
      await assertOrgWriteAllowed(userId, p.orgId, "issueTracker");
      const resolved = await resolveIssueTracker(p.orgId, "jira");
      if (!resolved.ok) throw new Error("Jira is not connected");
      const created = await resolved.provider.createIssue({
        target: p.projectKey,
        title: p.summary,
        description: p.description,
        issueType: p.issueType,
        assigneeId: p.assigneeId,
      });
      audit(
        { userId, orgId: p.orgId, actorType: "agent" },
        "integration.issue_created",
        {
          targetType: "jira_issue",
          targetId: created.identifier ?? created.id,
        },
      );
      return {
        summary: `Created Jira issue "${p.summary}"${
          created.identifier ? ` (${created.identifier})` : ""
        }`,
      };
    }
    case "task_create": {
      const p = taskCreateSchema.parse(payload);
      const resolved = await resolveTaskProvider(userId, p.provider);
      if (!resolved.ok) throw new Error("No task app is connected");
      const provider = p.provider
        ? taskProviderFor(p.provider, userId)
        : resolved.provider;
      const created = await provider.createTask({
        title: p.title,
        notes: p.notes,
        dueDate: p.dueDate,
        projectId: p.projectId,
      });
      return {
        summary: `Created ${provider.app} task "${p.title}"${
          created.url ? ` — ${created.url}` : ""
        }`,
      };
    }
    case "support_create_ticket": {
      const p = supportCreateTicketSchema.parse(payload);
      await assertOrgWriteAllowed(userId, p.orgId, "support");
      const resolved = await resolveSupportProvider(p.orgId);
      if (!resolved.ok) throw new Error("No support desk is connected");
      const result = await resolved.provider.createTicket({
        requesterEmail: p.requesterEmail,
        subject: p.subject,
        body: p.body,
        priority: p.priority,
      });
      if (!result.ok) {
        throw new Error(
          `${resolved.provider.desk} ticket creation is not supported by the connected integration`,
        );
      }
      // Link the ticket to the shared-inbox thread + record the event.
      if (p.sharedInboxId && p.threadId) {
        await db.threadAssignment.updateMany({
          where: { sharedInboxId: p.sharedInboxId, threadId: p.threadId },
          data: {
            supportProvider: resolved.provider.desk,
            supportTicketId: result.id,
          },
        });
        await db.assignmentEvent.create({
          data: {
            sharedInboxId: p.sharedInboxId,
            threadId: p.threadId,
            actorUserId: userId,
            kind: "ticket_created",
            meta: { ticketId: result.id, desk: resolved.provider.desk },
          },
        });
      }
      audit(
        { userId, orgId: p.orgId, actorType: "agent" },
        "integration.ticket_created",
        {
          targetType: `${resolved.provider.desk}_ticket`,
          targetId: result.id,
        },
      );
      return {
        summary: `Created ${resolved.provider.desk} ticket ${result.id}`,
      };
    }
    case "support_reply_ticket": {
      const p = supportReplyTicketSchema.parse(payload);
      await assertOrgWriteAllowed(userId, p.orgId, "support");
      const resolved = await resolveSupportProvider(p.orgId);
      if (!resolved.ok) throw new Error("No support desk is connected");
      await resolved.provider.replyTicket({
        ticketId: p.ticketId,
        body: p.body,
        public: p.public,
      });
      audit(
        { userId, orgId: p.orgId, actorType: "agent" },
        "integration.ticket_updated",
        {
          targetType: `${resolved.provider.desk}_ticket_reply`,
          targetId: p.ticketId,
        },
      );
      return {
        summary: `${p.public ? "Replied to" : "Noted on"} ${resolved.provider.desk} ticket ${p.ticketId}`,
      };
    }
    case "support_update_ticket": {
      const p = supportUpdateTicketSchema.parse(payload);
      await assertOrgWriteAllowed(userId, p.orgId, "support");
      const resolved = await resolveSupportProvider(p.orgId);
      if (!resolved.ok) throw new Error("No support desk is connected");
      await resolved.provider.updateTicket({
        ticketId: p.ticketId,
        status: p.status,
        assigneeId: p.assigneeId,
        priority: p.priority,
      });
      audit(
        { userId, orgId: p.orgId, actorType: "agent" },
        "integration.ticket_updated",
        {
          targetType: `${resolved.provider.desk}_ticket_update`,
          targetId: p.ticketId,
        },
      );
      return {
        summary: `Updated ${resolved.provider.desk} ticket ${p.ticketId}`,
      };
    }
    default:
      throw new Error(`Unknown pending action kind: ${kind}`);
  }
}
