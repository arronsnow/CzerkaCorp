// Tiny path router. Patterns like "/api/me/characters/:id"; params are strings.

export function compile(path) {
  const names = [];
  const src = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:(\w+)/g, (_, n) => (names.push(n), "([^/]+)"));
  return { re: new RegExp(`^${src}/?$`), names };
}

// Returns { route, params } or null. A path match with the wrong method is also null (→ 404).
export function match(routes, method, pathname) {
  const m = method === "HEAD" ? "GET" : method;
  for (const route of routes) {
    if (route.method !== m) continue;
    route._c ||= compile(route.path);
    const hit = route._c.re.exec(pathname);
    if (!hit) continue;
    const params = {};
    try {
      route._c.names.forEach((n, i) => { params[n] = decodeURIComponent(hit[i + 1]); });
    } catch { return null; }
    return { route, params };
  }
  return null;
}
