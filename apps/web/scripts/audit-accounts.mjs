/** Exhibition account inventory: role, id, email, profile, status, activity. */
import { prisma } from "@unisphere/db";

const users = await prisma.user.findMany({
  orderBy: [{ role: "asc" }, { registrationNo: "asc" }],
  select: {
    id: true,
    name: true,
    email: true,
    role: true,
    department: true,
    registrationNo: true,
    employeeId: true,
    isActive: true,
    clerkId: true,
    createdAt: true,
    studentProfile: { select: { program: true, batch: true, semester: true, section: true } },
    facultyProfile: { select: { designation: true, office: true } },
    _count: { select: { notifications: true, complaints: true, issuesRaised: true } },
  },
});

console.log("ROLE".padEnd(12) + "ID".padEnd(12) + "EMAIL".padEnd(30) + "ACTIVE  CLERK  PROFILE");
console.log("-".repeat(108));
for (const u of users) {
  const id = u.registrationNo ?? u.employeeId ?? "—";
  const p = u.studentProfile
    ? `${u.studentProfile.program} b${u.studentProfile.batch} s${u.studentProfile.semester ?? "?"} sec${u.studentProfile.section ?? "?"}`
    : u.facultyProfile
      ? `${u.facultyProfile.designation ?? "faculty"} ${u.facultyProfile.office ?? ""}`
      : "—";
  const clerk = u.clerkId.startsWith("pending:") ? "PENDING" : "yes";
  console.log(
    u.role.padEnd(12) + String(id).padEnd(12) + u.email.padEnd(30) + String(u.isActive).padEnd(7) + clerk.padEnd(7) +
      `${p}  | ${u.name} | dept=${u.department ?? "—"} | notif=${u._count.notifications} cmp=${u._count.complaints} iss=${u._count.issuesRaised}`,
  );
}

console.log("\nDepartments:", (await prisma.department.findMany({ select: { name: true, code: true } })).map((d) => `${d.name} (${d.code})`).join(", "));
console.log("Classes:", (await prisma.courseClass.findMany({ select: { courseCode: true, section: true, department: true, semester: true } })).map((c) => `${c.courseCode}/${c.section}/${c.department}/s${c.semester}`).join(" "));
await prisma.$disconnect();
