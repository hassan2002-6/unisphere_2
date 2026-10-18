# W5 audit v2: routes vs links (catch-all aware), nav coverage per role, orphan detection.
import io, os, re, json

ROOT = "."
APP = os.path.join(ROOT, "src", "app")
SRC = os.path.join(ROOT, "src")

def seg_list(rel):
    return [p for p in rel.split("/") if p and not (p.startswith("(") and p.endswith(")"))]

def collect_routes():
    routes = []
    for dirpath, dirnames, filenames in os.walk(APP):
        rel = os.path.relpath(dirpath, APP).replace("\\", "/")
        if rel.startswith("api"):
            continue
        if "page.tsx" in filenames:
            routes.append("/" + "/".join(seg_list(rel)) if rel != "." else "/")
    return routes

def normalize(target):
    t = target.split("?")[0].split("#")[0]
    if not t.startswith("/"):
        return None
    t = re.sub(r"\$\{[^}]*\}", "*", t)
    while "//" in t:
        t = t.replace("//", "/")
    return t.rstrip("/") or "/"

def matches(route, target):
    if route == target:
        return True
    rp, tp = route.strip("/").split("/"), target.strip("/").split("/")
    i = 0
    while i < len(rp) and i < len(tp):
        seg = rp[i]
        if seg.startswith("[[..."):
            return True  # optional catch-all: matches zero or more segments
        if seg.startswith("[..."):
            return True  # required catch-all: one or more (approximation)
        if seg.startswith("[") and seg.endswith("]"):
            i += 1
            continue
        if tp[i] == "*" or tp[i].endswith("*"):
            # wildcard segment (or literal followed by an interpolated suffix)
            if tp[i] != "*" and not seg.startswith(tp[i][:-1]):
                return False
            i += 1
            continue
        if seg != tp[i]:
            return False
        i += 1
    if i == len(rp) and i == len(tp):
        return True
    # optional catch-all already handled; required catch-all needs target to continue
    if i < len(rp) and rp[i].startswith("[[..."):
        return True  # optional catch-all with zero remaining segments
    if i < len(rp) and rp[i].startswith("[..."):
        return i < len(tp)
    return False

LINK_PATTERNS = [
    re.compile(r'href=\{?["`]([^"`]+)["`]\}?'),
    re.compile(r'href:\s*"([^"]+)"'),
    re.compile(r'(?:router\.(?:push|replace)|redirect)\(\s*["`]([^"`]+)["`]'),
    re.compile(r'const\s+\w+\s*=\s*`(/[^`]+)`'),
    re.compile(r'const\s+\w+\s*=\s*"(/[^"]+)"'),
]

def collect_links():
    links = {}
    for dirpath, _, filenames in os.walk(SRC):
        for fn in filenames:
            if not fn.endswith((".tsx", ".ts")):
                continue
            p = os.path.join(dirpath, fn)
            text = io.open(p, encoding="utf8", errors="ignore").read()
            for pat in LINK_PATTERNS:
                for m in pat.findall(text):
                    if m.startswith("/"):
                        links.setdefault(m, []).append(os.path.relpath(p, ROOT).replace("\\", "/"))
    return links

routes = collect_routes()
links = collect_links()

dead = []
for target, files in sorted(links.items()):
    n = normalize(target)
    if n is None or n.startswith("/api"):
        continue
    if not any(matches(r, n) for r in routes):
        dead.append((target, n, sorted(set(files))[:3]))

nav_src = io.open(os.path.join(SRC, "lib", "nav.ts"), encoding="utf8").read()
nav_hrefs = re.findall(r'href:\s*"([^"]+)"', nav_src)
nav_dead = [h for h in nav_hrefs if not any(matches(r, normalize(h)) for r in routes)]

link_norms = {normalize(t) for t in links if normalize(t)}
orphans = []
for r in routes:
    if any(matches(r, ln) or matches(ln, r) for ln in link_norms):
        continue
    if r in ("/", "/sign-in", "/sign-up", "/sso-callback", "/account-disabled", "/unauthorized", "/not-provisioned", "/setup-needed"):
        continue
    orphans.append(r)

print("routes:", len(routes), "| distinct link targets:", len(links), "| nav entries:", len(nav_hrefs))
print("\n== DEAD LINK TARGETS ==")
for t, n, files in dead:
    print(f"  {t} -> {n}  [{', '.join(files)}]")
print("  total:", len(dead))
print("\n== NAV ENTRY WITH NO ROUTE ==")
for h in nav_dead:
    print("  " + h)
print("  total:", len(nav_dead))
print("\n== ORPHANS (no inbound link at all) ==")
for o in orphans:
    print("  " + o)
print("  total:", len(orphans))
