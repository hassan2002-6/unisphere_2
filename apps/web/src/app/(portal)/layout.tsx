import { requireUser } from "@/lib/auth";
import { getUnreadCount } from "@/server/services/notifications";
import { getUnreadMessageCount } from "@/server/services/messages";
import { PortalShell } from "@/components/portal-shell";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  let unreadCount = 0;
  let unreadMessages = 0;
  try {
    [unreadCount, unreadMessages] = await Promise.all([getUnreadCount(user.id), getUnreadMessageCount(user)]);
  } catch {
    unreadCount = 0; // DB down → no badge, page content explains
    unreadMessages = 0;
  }
  return (
    <PortalShell
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        registrationNo: user.registrationNo,
        employeeId: user.employeeId,
        hasAvatar: Boolean(user.avatarMime),
        avatarVersion: user.avatarUpdatedAt?.getTime() ?? null,
      }}
      unreadCount={unreadCount}
      unreadMessages={unreadMessages}
    >
      {children}
    </PortalShell>
  );
}
