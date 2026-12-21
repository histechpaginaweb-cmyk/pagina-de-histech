import { describe, expect, it } from "vitest";
import { buildTicketPayload, ticketDetailPath, ticketsListPath } from "./ticket-form";

const baseForm = {
  companyId: "",
  assetId: "",
  area: "",
  category: "HARDWARE",
  priority: "MEDIA",
  subject: "  Printer down  ",
  description: "  It does not print  ",
};

describe("buildTicketPayload", () => {
  it("includes the selected company for admins", () => {
    const payload = buildTicketPayload({ ...baseForm, companyId: "c1", assetId: "a1" }, "ADMIN_HISTECH");
    expect(payload).toEqual({
      companyId: "c1",
      assetId: "a1",
      area: undefined,
      category: "HARDWARE",
      priority: "MEDIA",
      subject: "Printer down",
      description: "It does not print",
    });
  });

  it("never sends companyId for client roles", () => {
    const payload = buildTicketPayload({ ...baseForm, companyId: "c1" }, "CLIENT");
    expect(payload).not.toHaveProperty("companyId");
    expect(payload.assetId).toBeUndefined();
  });
});

describe("ticket paths", () => {
  it("routes admins to the admin ticket screens", () => {
    expect(ticketDetailPath("ADMIN_HISTECH", "t1")).toBe("/portal/admin/tickets/t1");
    expect(ticketsListPath("ADMIN_HISTECH")).toBe("/portal/admin/tickets");
  });

  it("routes clients and leaders to their own ticket screens", () => {
    expect(ticketDetailPath("LIDER", "t1")).toBe("/portal/tickets/t1");
    expect(ticketsListPath("CLIENT")).toBe("/portal/tickets");
  });
});
