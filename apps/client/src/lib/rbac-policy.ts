export const ROLE_NAMES = ["ADMIN", "MANAGER", "SUPERVISOR", "OPERATOR", "VIEWER"] as const;

export type RoleName = (typeof ROLE_NAMES)[number];
export type AccessKind = "full" | "write" | "read" | "restricted" | "none" | "unknown";
export type ModuleKey =
  | "dashboard"
  | "warehouses"
  | "locations"
  | "inventory"
  | "scanner"
  | "products"
  | "suppliers"
  | "customers"
  | "orders"
  | "receiving"
  | "shipments"
  | "stock-audits"
  | "replenishment"
  | "reports"
  | "user-management"
  | "roles-permissions"
  | "audit-logs"
  | "company-profile"
  | "settings"
  | "profile"
  | "import-center"
  | "qr-codes";

export type ModulePolicy = {
  key: ModuleKey;
  label: string;
  description: string;
  source:
    | "Backend route roles"
    | "Authenticated read + Admin write"
    | "Backend route roles + PIN"
    | "Frontend navigation only"
    | "Backend + frontend";
  access: Record<RoleName, AccessKind>;
  writeAccess?: Partial<Record<RoleName, AccessKind>>;
  frontendVisible: Record<RoleName, boolean>;
};

export type RoleDefinition = {
  name: RoleName;
  description: string;
  accessLevel: "Full Access" | "Operational" | "Limited" | "Execution" | "Read-only";
  allowedOperations: string[];
  restrictedOperations: string[];
  adminCapabilities: string[];
};

const allRead: Record<RoleName, AccessKind> = {
  ADMIN: "read",
  MANAGER: "read",
  SUPERVISOR: "read",
  OPERATOR: "read",
  VIEWER: "read",
};

const allVisible: Record<RoleName, boolean> = {
  ADMIN: true,
  MANAGER: true,
  SUPERVISOR: true,
  OPERATOR: true,
  VIEWER: true,
};

const adminOnly: Record<RoleName, AccessKind> = {
  ADMIN: "full",
  MANAGER: "none",
  SUPERVISOR: "none",
  OPERATOR: "none",
  VIEWER: "none",
};

const adminOnlyVisible: Record<RoleName, boolean> = {
  ADMIN: true,
  MANAGER: false,
  SUPERVISOR: false,
  OPERATOR: false,
  VIEWER: false,
};

const operationalWrite: Record<RoleName, AccessKind> = {
  ADMIN: "full",
  MANAGER: "write",
  SUPERVISOR: "write",
  OPERATOR: "read",
  VIEWER: "read",
};

export const MODULE_POLICIES: ModulePolicy[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    description: "Live dashboard and warehouse overview.",
    source: "Backend route roles",
    access: allRead,
    frontendVisible: allVisible,
  },
  {
    key: "warehouses",
    label: "Warehouses",
    description: "Warehouse directory and facility records.",
    source: "Backend route roles",
    access: operationalWrite,
    frontendVisible: allVisible,
  },
  {
    key: "locations",
    label: "Locations",
    description: "Warehouse zones, aisles, racks, shelves, and bins.",
    source: "Backend route roles",
    access: operationalWrite,
    frontendVisible: allVisible,
  },
  {
    key: "inventory",
    label: "Inventory / Stock Management",
    description: "Balances, adjustments, imports, and stock transfers.",
    source: "Backend route roles",
    access: {
      ADMIN: "full",
      MANAGER: "write",
      SUPERVISOR: "write",
      OPERATOR: "write",
      VIEWER: "read",
    },
    frontendVisible: allVisible,
  },
  {
    key: "scanner",
    label: "Scanner",
    description: "Product and location scanning interfaces.",
    source: "Backend route roles",
    access: allRead,
    frontendVisible: allVisible,
  },
  {
    key: "products",
    label: "Products",
    description: "Product catalog, SKU, pricing, and stock limits.",
    source: "Backend route roles",
    access: operationalWrite,
    frontendVisible: allVisible,
  },
  {
    key: "suppliers",
    label: "Suppliers",
    description: "Supplier records and purchasing relationships.",
    source: "Backend route roles",
    access: operationalWrite,
    frontendVisible: allVisible,
  },
  {
    key: "customers",
    label: "Customers",
    description: "Customer records and sales relationships.",
    source: "Backend route roles",
    access: operationalWrite,
    frontendVisible: allVisible,
  },
  {
    key: "orders",
    label: "Orders",
    description: "Purchase and sales order creation, updates, and transitions.",
    source: "Backend route roles",
    access: {
      ADMIN: "full",
      MANAGER: "write",
      SUPERVISOR: "write",
      OPERATOR: "restricted",
      VIEWER: "read",
    },
    frontendVisible: allVisible,
  },
  {
    key: "receiving",
    label: "Receiving / GRN",
    description: "Goods receipt records and purchase-order receiving.",
    source: "Backend route roles",
    access: {
      ADMIN: "full",
      MANAGER: "write",
      SUPERVISOR: "write",
      OPERATOR: "write",
      VIEWER: "read",
    },
    frontendVisible: allVisible,
  },
  {
    key: "shipments",
    label: "Shipments",
    description: "Shipment creation, fulfillment, dispatch, and tracking.",
    source: "Backend route roles",
    access: {
      ADMIN: "full",
      MANAGER: "write",
      SUPERVISOR: "write",
      OPERATOR: "restricted",
      VIEWER: "read",
    },
    frontendVisible: allVisible,
  },
  {
    key: "stock-audits",
    label: "Stock Audits",
    description: "Cycle counts, physical counts, review, and variance posting.",
    source: "Backend route roles",
    access: {
      ADMIN: "full",
      MANAGER: "write",
      SUPERVISOR: "write",
      OPERATOR: "restricted",
      VIEWER: "read",
    },
    frontendVisible: allVisible,
  },
  {
    key: "replenishment",
    label: "Replenishment",
    description: "Live stock recommendations and draft replenishment orders.",
    source: "Backend route roles",
    access: {
      ADMIN: "full",
      MANAGER: "write",
      SUPERVISOR: "write",
      OPERATOR: "write",
      VIEWER: "read",
    },
    frontendVisible: allVisible,
  },
  {
    key: "reports",
    label: "Reports",
    description: "Inventory, movement, order, and shipment reports.",
    source: "Backend route roles",
    access: allRead,
    frontendVisible: allVisible,
  },
  {
    key: "user-management",
    label: "User Management",
    description: "Create accounts, assign roles, activate or deactivate users.",
    source: "Backend route roles",
    access: adminOnly,
    frontendVisible: adminOnlyVisible,
  },
  {
    key: "roles-permissions",
    label: "Roles & Permissions",
    description: "Code-defined role policy inventory and comparison.",
    source: "Frontend navigation only",
    access: adminOnly,
    frontendVisible: adminOnlyVisible,
  },
  {
    key: "audit-logs",
    label: "Audit Logs",
    description: "Security session information and honest audit-history state.",
    source: "Backend route roles + PIN",
    access: adminOnly,
    frontendVisible: adminOnlyVisible,
  },
  {
    key: "company-profile",
    label: "Company Profile",
    description: "Company identity and business configuration.",
    source: "Backend + frontend",
    access: {
      ADMIN: "full",
      MANAGER: "read",
      SUPERVISOR: "read",
      OPERATOR: "read",
      VIEWER: "read",
    },
    frontendVisible: adminOnlyVisible,
  },
  {
    key: "settings",
    label: "Settings",
    description: "Read application settings; administrative updates and default restoration require ADMIN.",
    source: "Authenticated read + Admin write",
    access: allRead,
    writeAccess: { ADMIN: "full" },
    frontendVisible: adminOnlyVisible,
  },
  {
    key: "profile",
    label: "My Profile",
    description: "Personal profile, preferences, password, and sessions.",
    source: "Backend route roles",
    access: {
      ADMIN: "write",
      MANAGER: "write",
      SUPERVISOR: "write",
      OPERATOR: "write",
      VIEWER: "read",
    },
    frontendVisible: allVisible,
  },
  {
    key: "import-center",
    label: "Import Center",
    description: "CSV mapping, preview, upload, history, and import synchronization.",
    source: "Backend route roles",
    access: {
      ADMIN: "full",
      MANAGER: "write",
      SUPERVISOR: "read",
      OPERATOR: "read",
      VIEWER: "read",
    },
    frontendVisible: {
      ADMIN: false,
      MANAGER: false,
      SUPERVISOR: false,
      OPERATOR: false,
      VIEWER: false,
    },
  },
  {
    key: "qr-codes",
    label: "QR Code Management",
    description: "Manage registered product and warehouse-location QR labels and scan history.",
    source: "Backend route roles",
    access: {
      ADMIN: "full",
      MANAGER: "write",
      SUPERVISOR: "write",
      OPERATOR: "read",
      VIEWER: "read",
    },
    frontendVisible: allVisible,
  },
];

export const ROLE_DEFINITIONS: Record<RoleName, RoleDefinition> = {
  ADMIN: {
    name: "ADMIN",
    description: "Full administrator with account and system administration capabilities.",
    accessLevel: "Full Access",
    allowedOperations: [
      "Manage all operational records",
      "Manage users and role assignments",
      "Manage system and company settings",
      "Approve and post stock audits",
      "Use PIN-gated security information",
    ],
    restrictedOperations: [
      "The last active administrator cannot be demoted or deactivated",
      "Administrator overview and security data require PIN verification",
    ],
    adminCapabilities: [
      "User account administration",
      "System settings",
      "Company profile",
      "Security session information",
      "Role assignment",
    ],
  },
  MANAGER: {
    name: "MANAGER",
    description: "Operational manager with broad create, update, and delete access.",
    accessLevel: "Operational",
    allowedOperations: [
      "Create and update operational records",
      "Delete supported operational records",
      "Manage import mappings and uploads",
      "Create replenishment orders",
      "Approve and post stock audits",
    ],
    restrictedOperations: [
      "No user management",
      "No role or system administration",
      "No PIN-gated admin overview",
    ],
    adminCapabilities: [],
  },
  SUPERVISOR: {
    name: "SUPERVISOR",
    description: "Operational supervisor with create, update, receiving, and review access.",
    accessLevel: "Limited",
    allowedOperations: [
      "Create and update operational records",
      "Receive purchase orders",
      "Approve and post stock audits",
      "Pick, pack, and dispatch shipments",
    ],
    restrictedOperations: [
      "No operational record deletion",
      "No user management",
      "No system administration",
    ],
    adminCapabilities: [],
  },
  OPERATOR: {
    name: "OPERATOR",
    description: "Execution role focused on stock movement, receiving, fulfillment, and counts.",
    accessLevel: "Execution",
    allowedOperations: [
      "Adjust, import, and transfer inventory",
      "Receive purchase orders",
      "Pick, pack, and dispatch shipments",
      "Create, update, submit, and cancel stock audits",
      "Create replenishment draft orders",
    ],
    restrictedOperations: [
      "No catalog or order creation",
      "No record deletion",
      "No stock audit approval or posting",
      "No user or system administration",
    ],
    adminCapabilities: [],
  },
  VIEWER: {
    name: "VIEWER",
    description: "Read-only role for operational visibility.",
    accessLevel: "Read-only",
    allowedOperations: [
      "Read operational data",
      "Use the read-only assistant chat operation",
    ],
    restrictedOperations: [
      "All write operations are rejected by the auth guard",
      "No user or system administration",
    ],
    adminCapabilities: [],
  },
};

export function moduleByKey(key: ModuleKey): ModulePolicy {
  const policy = MODULE_POLICIES.find((item) => item.key === key);
  if (!policy) throw new Error(`Unknown RBAC module: ${key}`);
  return policy;
}

export function accessLabel(access: AccessKind): string {
  switch (access) {
    case "full":
      return "Full Access";
    case "write":
      return "Write Access";
    case "read":
      return "Read Access";
    case "restricted":
      return "Restricted";
    case "none":
      return "No Access";
    case "unknown":
      return "Not Configured";
  }
}
