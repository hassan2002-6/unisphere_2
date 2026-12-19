/** Shared shapes for account-provisioning forms (admin + coordinator). */

export type AccountCredentials = {
  institutionalId: string;
  email: string;
  name?: string;
  role?: string;
  /** True when Clerk accepted the initial password. */
  passwordSet: boolean;
  initialPassword?: string;
  accountStatus?: "PENDING_ACTIVATION" | "ACTIVE" | "SUSPENDED";
  loginUrl: string;
  activationUrl?: string;
  emailSent: boolean;
  emailReason?: string;
  qrUrl?: string;
  qrDataUrl?: string;
};

export type AccountActionState = {
  ok: boolean;
  message: string;
  link?: string;
  credentials?: AccountCredentials;
};
