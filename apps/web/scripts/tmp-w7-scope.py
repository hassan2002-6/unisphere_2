# W7: coordinator timetable scope — service enforcement + manager data filtering.
import io

p = "src/server/services/timetable-manage.ts"
s = io.open(p, encoding="utf8").read()

# 1. imports
old = 'import { can } from "@/lib/rbac";'
new = ('import { can } from "@/lib/rbac";\n'
       'import { hasWideTimetableScope, mayAssignCoordinator, mayCreateClassIn, mayManageClass, scopeDescription } from "@/lib/timetable-scope";')
assert old in s, "rbac import"
s = s.replace(old, new, 1)

# 2. listManagerClasses gains the coordinator
old = """    include: {
      faculty: { select: { id: true, name: true, employeeId: true } },
      slots: { orderBy: [{ day: "asc" }, { startMin: "asc" }] },
      _count: { select: { enrollments: true } },
    },"""
new = """    include: {
      faculty: { select: { id: true, name: true, employeeId: true } },
      coordinator: { select: { id: true, name: true, employeeId: true } },
      slots: { orderBy: [{ day: "asc" }, { startMin: "asc" }] },
      _count: { select: { enrollments: true } },
    },"""
assert old in s, "listManagerClasses include"
s = s.replace(old, new, 1)

# 3. scope assertions next to assertTimetableManager
old = """function assertTimetableManager(user: User) {
  if (!can(user.role, "timetable.manage")) {
    throw new ServiceError("forbidden", "Not permitted to edit the timetable", 403);
  }
}"""
new = """function assertTimetableManager(user: User) {
  if (!can(user.role, "timetable.manage")) {
    throw new ServiceError("forbidden", "Not permitted to edit the timetable", 403);
  }
}

/** §19-10: coordinators only touch sections inside their assigned scope. */
function assertClassScope(user: User, cls: { department: string; coordinatorId: string | null }) {
  if (!mayManageClass(user, cls)) {
    throw new ServiceError(
      "forbidden",
      `“${cls.department}” is outside your timetable scope — a coordinator can only manage their own department's sections (or sections assigned to them).`,
      403,
    );
  }
}

function assertNewClassScope(user: User, department: string) {
  if (!mayCreateClassIn(user, department)) {
    throw new ServiceError(
      "forbidden",
      `You cannot create sections for “${department}” — a coordinator can only create sections in their own department.`,
      403,
    );
  }
}"""
assert old in s, "assertTimetableManager"
s = s.replace(old, new, 1)

# 4. management data gains the caller + scope filtering + coordinator options
old = """export async function getTimetableManagerData(): Promise<{
  classes: ManagerClass[];
  clashes: Clash[];
  rooms: string[];
  faculty: Awaited<ReturnType<typeof listFacultyOptions>>;
}> {
  const classes = await listManagerClasses();
  const faculty = await listFacultyOptions();

  const report = await getClashReport();
  const rooms = [...new Set(classes.flatMap((c) => c.slots.map((s) => s.room)).filter((r): r is string => Boolean(r)))].sort();

  return { classes, clashes: report.active, rooms, faculty };
}"""
new = """export async function getTimetableManagerData(user: User): Promise<{
  classes: ManagerClass[];
  clashes: Clash[];
  rooms: string[];
  faculty: Awaited<ReturnType<typeof listFacultyOptions>>;
  coordinators: { id: string; name: string; employeeId: string | null }[];
  scope: { wide: boolean; description: string; visibleClasses: number; totalClasses: number };
}> {
  const all = await listManagerClasses();
  const faculty = await listFacultyOptions();

  const classes = all.filter((c) => mayManageClass(user, { department: c.department, coordinatorId: c.coordinatorId }));
  const report = await getClashReport();
  const rooms = [...new Set(classes.flatMap((c) => c.slots.map((s) => s.room)).filter((r): r is string => Boolean(r)))].sort();

  const coordinators = await prisma.user.findMany({
    where: { role: "COORDINATOR", isActive: true },
    select: { id: true, name: true, employeeId: true },
    orderBy: { name: "asc" },
  });

  return {
    classes,
    clashes: report.active,
    rooms,
    faculty,
    coordinators,
    scope: {
      wide: hasWideTimetableScope(user),
      description: scopeDescription(user),
      visibleClasses: classes.length,
      totalClasses: all.length,
    },
  };
}"""
assert old in s, "getTimetableManagerData"
s = s.replace(old + "\n", new + "\n", 1)

# 5. saveSlot scope check
old = """  const cls = await prisma.courseClass.findUnique({
    where: { id: input.classId },
    include: { faculty: { select: { id: true, name: true } }, slots: true },
  });
  if (!cls) throw new ServiceError("not_found", "Class not found", 404);

  if (input.id) {
    const existing = cls.slots.find((s) => s.id === input.id);
    if (!existing) throw new ServiceError("not_found", "That session is not part of this class", 404);
  }"""
new = """  const cls = await prisma.courseClass.findUnique({
    where: { id: input.classId },
    include: { faculty: { select: { id: true, name: true } }, slots: true },
  });
  if (!cls) throw new ServiceError("not_found", "Class not found", 404);
  assertClassScope(user, cls);

  if (input.id) {
    const existing = cls.slots.find((s) => s.id === input.id);
    if (!existing) throw new ServiceError("not_found", "That session is not part of this class", 404);
  }"""
assert old in s, "saveSlot cls"
s = s.replace(old, new, 1)

# 6. deleteSlot scope check — locate its slot fetch
old_delete = """export async function deleteSlot(user: User, id: string, note?: string | null) {"""
idx = s.index(old_delete)
seg = s[idx:idx + 900]
print("deleteSlot head:\n", seg[:600])
io.open("/tmp/deleteSlot-seg.txt", "w", encoding="utf8").write(seg)
io.open(p, "w", encoding="utf8", newline="").write(s)
print("part 1 applied; deleteSlot segment saved for inspection")
