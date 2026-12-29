import { describe, expect, it } from "vitest";
import {
  MODULE_POLICIES,
  ROLE_DEFINITIONS,
  ROLE_NAMES,
  accessLabel,
  moduleByKey,
} from "@/lib/rbac-policy";

describe("RBAC policy inventory", () => {
  it("contains all code-defined roles and policy modules", () => {
    expect(ROLE_NAMES).toEqual(["ADMIN", "MANAGER", "SUPERVISOR", "OPERATOR", "VIEWER"]);
    expect(Object.keys(ROLE_DEFINITIONS)).toEqual(ROLE_NAMES);
    expect(MODULE_POLICIES.length).toBeGreaterThan(15);
  });

  it("reflects backend route restrictions without inventing permissions", () => {
    expect(moduleByKey("inventory").access.OPERATOR).toBe("write");
    expect(moduleByKey("inventory").access.VIEWER).toBe("read");
    expect(moduleByKey("orders").access.OPERATOR).toBe("restricted");
    expect(moduleByKey("user-management").access.ADMIN).toBe("full");
    expect(moduleByKey("user-management").access.MANAGER).toBe("none");
    expect(moduleByKey("roles-permissions").source).toBe("Frontend navigation only");
    expect(moduleByKey("settings").access.ADMIN).toBe("read");
    expect(moduleByKey("settings").access.MANAGER).toBe("read");
    expect(moduleByKey("settings").access.SUPERVISOR).toBe("read");
    expect(moduleByKey("settings").access.OPERATOR).toBe("read");
    expect(moduleByKey("settings").access.VIEWER).toBe("read");
    expect(moduleByKey("settings").writeAccess?.ADMIN).toBe("full");
    expect(moduleByKey("settings").writeAccess?.MANAGER).toBeUndefined();
    expect(moduleByKey("qr-codes").access.ADMIN).toBe("full");
    expect(moduleByKey("qr-codes").access.MANAGER).toBe("write");
    expect(moduleByKey("qr-codes").access.SUPERVISOR).toBe("write");
    expect(moduleByKey("qr-codes").access.OPERATOR).toBe("read");
    expect(moduleByKey("qr-codes").access.VIEWER).toBe("read");
  });

  it("labels access indicators consistently", () => {
    expect(accessLabel("full")).toBe("Full Access");
    expect(accessLabel("write")).toBe("Write Access");
    expect(accessLabel("read")).toBe("Read Access");
    expect(accessLabel("restricted")).toBe("Restricted");
    expect(accessLabel("none")).toBe("No Access");
    expect(accessLabel("unknown")).toBe("Not Configured");
  });
});
