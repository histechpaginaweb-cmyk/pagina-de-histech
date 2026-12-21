// Pure helpers for the "create ticket" form, shared by client roles and admins.
import type { Role } from "./types";

export interface TicketFormState {
  companyId: string;
  assetId: string;
  area: string;
  category: string;
  priority: string;
  subject: string;
  description: string;
}

export interface TicketCreatePayload {
  companyId?: string;
  assetId?: string;
  area?: string;
  category: string;
  priority: string;
  subject: string;
  description: string;
}

export const isAdminRole = (role: Role | undefined) => role === "ADMIN_HISTECH";

// Admins must choose the target company; client roles always use their own
// company, which the backend derives from the session.
export function buildTicketPayload(form: TicketFormState, role: Role | undefined): TicketCreatePayload {
  const payload: TicketCreatePayload = {
    assetId: form.assetId || undefined,
    area: form.area || undefined,
    category: form.category,
    priority: form.priority,
    subject: form.subject.trim(),
    description: form.description.trim(),
  };
  if (isAdminRole(role)) payload.companyId = form.companyId || undefined;
  return payload;
}

export const ticketsListPath = (role: Role | undefined) =>
  isAdminRole(role) ? "/portal/admin/tickets" : "/portal/tickets";

export const ticketDetailPath = (role: Role | undefined, id: string) => `${ticketsListPath(role)}/${id}`;
